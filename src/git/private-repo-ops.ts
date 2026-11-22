// Sync-time and setup git flows for the private clone (§10.2–§10.6).
// No `vscode` import — must stay portable. Hard rule 9: git via spawn +
// argument array. Hard rule 7: no stderr in errors or results.

import type { Dirent } from "node:fs";
import * as fsp from "node:fs/promises";
import * as path from "node:path";
import type { SyncResult } from "../core/types";
import { readIfExists } from "../core/fsx";
import { runGit, fail } from "./git";
import { cloneWorkingTree, windowsCheckoutArgs } from "./windows-checkout";
import type { GitIdentity, PrivateRepo } from "./private-repo";

/** The blocked variant of SyncResult, returned when an operation is refused. */
export type BlockedResult = Extract<SyncResult, { status: "blocked" }>;

/** Fetch, push and re-clone get the long timeout (SPEC §10.1). */
const LONG_TIMEOUT_MS = 300_000;

interface PorcelainEntry {
  status: string;
  /** Repo-relative path with `/` separators (porcelain format). */
  repoPath: string;
}

/** Parses `git status --porcelain` output; rename entries keep both sides. */
function parsePorcelain(stdout: string): PorcelainEntry[] {
  const entries: PorcelainEntry[] = [];
  for (const line of stdout.split("\n")) {
    if (line.length < 4) continue;
    const status = line.slice(0, 2);
    let repoPath = line.slice(3);
    // Rename/copy lines look like `R  old -> new`.
    const arrow = repoPath.indexOf(" -> ");
    if (arrow !== -1) {
      repoPath = repoPath.slice(arrow + 4);
    }
    entries.push({ status, repoPath });
  }
  return entries;
}

/** §10.2: the local config settings every clone gets. */
export async function applyCloneSetup(
  repo: PrivateRepo,
  identity?: GitIdentity
): Promise<void> {
  const settings: Array<[string, string]> = [
    ["core.autocrlf", "false"],
    ["core.longpaths", "true"],
    ["commit.gpgsign", "false"],
  ];
  for (const [key, value] of settings) {
    const r = await runGit(["config", key, value], { cwd: repo.repoDir });
    if (r.code !== 0) fail("failed to configure the clone");
  }
  const name = await resolvedConfig(repo.repoDir, "user.name");
  const email = await resolvedConfig(repo.repoDir, "user.email");
  if (name === undefined && email === undefined && identity) {
    await setConfig(repo.repoDir, "user.name", identity.name);
    await setConfig(repo.repoDir, "user.email", identity.email);
  }
}

/** `git config <key>` resolved against local + global; undefined when unset. */
async function resolvedConfig(cwd: string, key: string): Promise<string | undefined> {
  const r = await runGit(["config", "--get", key], { cwd });
  return r.code === 0 ? r.stdout.trim() : undefined;
}

async function setConfig(cwd: string, key: string, value: string): Promise<void> {
  const r = await runGit(["config", key, value], { cwd });
  if (r.code !== 0) fail("failed to store git identity");
}

/** §10.6: initializes a remote that has no default branch after clone. */
export async function initializeEmptyRemote(
  repo: PrivateRepo,
  url: string,
  identity?: GitIdentity
): Promise<void> {
  if (await remoteHasBranch(repo)) return;
  if (await tryInitializeAndPush(repo)) return;

  // The push was rejected: someone else initialized the remote at the same
  // time. Delete the clone and clone again (SPEC §10.6).
  await fsp.rm(repo.repoDir, { recursive: true, force: true });
  await cloneWorkingTree(url, repo.repoDir, LONG_TIMEOUT_MS, repo.branchName);
  await applyCloneSetup(repo, identity);
  if (await remoteHasBranch(repo)) return;
  if (!(await tryInitializeAndPush(repo))) {
    fail("could not initialize the empty remote");
  }
}

async function remoteHasBranch(repo: PrivateRepo): Promise<boolean> {
  const r = await runGit(
    ["rev-parse", "--verify", "--quiet", `refs/remotes/origin/${repo.branchName}`],
    { cwd: repo.repoDir }
  );
  return r.code === 0;
}

async function tryInitializeAndPush(repo: PrivateRepo): Promise<boolean> {
  await fsp.writeFile(path.join(repo.repoDir, "pacm.json"), '{"version": 1}\n');
  await fsp.writeFile(path.join(repo.repoDir, ".gitattributes"), "* -text\n");
  const add = await runGit(["add", "pacm.json", ".gitattributes"], {
    cwd: repo.repoDir,
  });
  if (add.code !== 0) return false;
  const commit = await runGit(["commit", "-m", "pacm: initialize repository"], {
    cwd: repo.repoDir,
  });
  if (commit.code !== 0) return false;
  const push = await runGit(["push", "-u", "origin", repo.branchName], {
    cwd: repo.repoDir,
    timeoutMs: LONG_TIMEOUT_MS,
  });
  return push.code === 0;
}

/**
 * "Back up and discard" (§10.3): copies every dirty file into `backupDir`
 * (repo-relative layout, `-uall` so untracked files are listed individually),
 * then restores a clean tree: mixed `git reset` (never `reset --hard` —
 * hard rule 4) + `git checkout -- .` + manual removal of untracked files
 * (never `git clean` — hard rule 3).
 */
export async function backupAndDiscard(
  repo: PrivateRepo,
  backupDir: string
): Promise<void> {
  if (!(await repo.isCloned())) fail("no clone to back up");
  const status = await runGit(["status", "--porcelain", "-uall"], {
    cwd: repo.repoDir,
  });
  if (status.code !== 0) fail("git status failed");
  const entries = parsePorcelain(status.stdout);

  await fsp.mkdir(backupDir, { recursive: true });
  for (const entry of entries) {
    // A deletion has no work-tree content left to copy; HEAD still holds it.
    if (entry.status[0] === "D") continue;
    const from = path.join(repo.repoDir, ...entry.repoPath.split("/"));
    const to = path.join(backupDir, ...entry.repoPath.split("/"));
    try {
      await fsp.access(from);
    } catch {
      continue; // e.g. the new side of a rename that vanished meanwhile
    }
    await fsp.mkdir(path.dirname(to), { recursive: true });
    await fsp.copyFile(from, to);
  }

  // Discard: unstage, restore tracked files, drop untracked files.
  const reset = await runGit(["reset"], { cwd: repo.repoDir });
  if (reset.code !== 0) fail("git reset failed");
  const checkout = await runGit(["checkout", "--", "."], { cwd: repo.repoDir });
  if (checkout.code !== 0) fail("git checkout failed");
  for (const entry of entries) {
    if (!entry.status.startsWith("??")) continue;
    const abs = path.join(repo.repoDir, ...entry.repoPath.split("/"));
    await fsp.rm(abs, { force: true });
  }
}

/**
 * SPEC §10.4: `git fetch origin <branch>` then `git merge --ff-only
 * origin/<branch>`; returns the new HEAD. A fetch failure maps to
 * `blocked/auth` when credentials are involved, else `blocked/offline`.
 * stderr is never surfaced (hard rule 7).
 */
export async function fetchAndFastForward(
  repo: PrivateRepo
): Promise<string | BlockedResult> {
  const fetch = await runGit(["fetch", "origin", repo.branchName], {
    cwd: repo.repoDir,
    timeoutMs: LONG_TIMEOUT_MS,
  });
  if (fetch.code !== 0) {
    // Auth failures are recognizable without echoing stderr (hard rule 7).
    const looksAuth =
      /authenticat|401|403|permission denied|could not read username|invalid credentials/i.test(
        fetch.stderr
      );
    return { status: "blocked", reason: looksAuth ? "auth" : "offline" };
  }
  const target = `refs/remotes/origin/${repo.branchName}`;
  const revisions = await Promise.all(["HEAD", target].map((ref) =>
    runGit(["rev-parse", "--verify", ref + "^{commit}"], { cwd: repo.repoDir }),
  ));
  if (revisions.some((revision) => revision.code !== 0)) fail("could not resolve fast-forward commits");
  const commits = revisions.map((revision) => revision.stdout.trim());
  const options = await windowsCheckoutArgs(repo.repoDir, commits);
  const merge = await runGit([...options, "merge", "--ff-only", commits[1]], { cwd: repo.repoDir });
  if (merge.code !== 0) fail("fast-forward merge failed");
  const head = await runGit(["rev-parse", "HEAD"], { cwd: repo.repoDir });
  if (head.code !== 0) fail("git rev-parse failed");
  return head.stdout.trim();
}

/**
 * SPEC §10.4: `git add -A -- <paths>` then `git commit -m <message>`;
 * returns the new commit id, or null when nothing was staged for those paths.
 */
export async function commitPaths(
  repo: PrivateRepo,
  paths: string[],
  message: string
): Promise<string | null> {
  if (paths.length === 0) return null;
  const add = await runGit(["add", "-A", "--", ...paths], { cwd: repo.repoDir });
  if (add.code !== 0) fail("git add failed");
  const staged = await runGit(["diff", "--cached", "--quiet", "--", ...paths], {
    cwd: repo.repoDir,
  });
  if (staged.code === 0) return null; // nothing changed among the given paths
  const commit = await runGit(["commit", "-m", message], { cwd: repo.repoDir });
  if (commit.code !== 0) fail("git commit failed");
  const head = await runGit(["rev-parse", "HEAD"], { cwd: repo.repoDir });
  if (head.code !== 0) fail("git rev-parse failed");
  return head.stdout.trim();
}

/**
 * SPEC §10.4: `git push --porcelain origin <branch>`; `ok` on exit 0,
 * `rejected` when a line starts with `!` and contains `[rejected]`,
 * otherwise `error`.
 */
export async function push(repo: PrivateRepo): Promise<"ok" | "rejected" | "error"> {
  const r = await runGit(["push", "--porcelain", "origin", repo.branchName], {
    cwd: repo.repoDir,
    timeoutMs: LONG_TIMEOUT_MS,
  });
  if (r.code === 0) return "ok";
  for (const line of r.stdout.split("\n")) {
    if (line.startsWith("!") && line.includes("[rejected]")) return "rejected";
  }
  return "error";
}

/**
 * SPEC §10.5: the ONLY place `git reset --hard` is used (hard rule 4).
 * All guards must hold, in order: HEAD == runCommit, runCommit^ == T, and a
 * clean `git status --porcelain`. Then `git reset --hard <T>`. On any guard
 * failure nothing is done and the blocked result is returned.
 */
export async function undoRunCommit(
  repo: PrivateRepo,
  T: string,
  runCommit: string
): Promise<void | BlockedResult> {
  const head = await runGit(["rev-parse", "HEAD"], { cwd: repo.repoDir });
  if (head.code !== 0 || head.stdout.trim() !== runCommit) {
    return { status: "blocked", reason: "clone-unpushed" };
  }
  const parent = await runGit(["rev-parse", `${runCommit}^`], { cwd: repo.repoDir });
  if (parent.code !== 0 || parent.stdout.trim() !== T) {
    return { status: "blocked", reason: "clone-unpushed" };
  }
  const status = await runGit(["status", "--porcelain"], { cwd: repo.repoDir });
  if (status.code !== 0 || status.stdout.trim() !== "") {
    return { status: "blocked", reason: "clone-unpushed" };
  }
  const options = await windowsCheckoutArgs(repo.repoDir, [runCommit, T]);
  const reset = await runGit([...options, "reset", "--hard", T], { cwd: repo.repoDir });
  if (reset.code !== 0) fail("git reset failed");
}

/** Reads a clone file (repo-relative path, `/` separators); undefined when missing. */
export async function readFile(
  repo: PrivateRepo,
  repoPath: string
): Promise<Uint8Array | undefined> {
  return readIfExists(path.join(repo.repoDir, ...repoPath.split("/")));
}

/** Lists files directly inside a clone directory; repo-relative `/` paths. */
export async function listFiles(
  repo: PrivateRepo,
  dirRepoPath: string
): Promise<string[]> {
  const abs =
    dirRepoPath === ""
      ? repo.repoDir
      : path.join(repo.repoDir, ...dirRepoPath.split("/"));
  let entries: Dirent[];
  try {
    entries = await fsp.readdir(abs, { withFileTypes: true });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw e;
  }
  const prefix = dirRepoPath === "" ? "" : `${dirRepoPath}/`;
  return entries
    .filter((entry) => !entry.isDirectory())
    .map((entry) => prefix + entry.name);
}
