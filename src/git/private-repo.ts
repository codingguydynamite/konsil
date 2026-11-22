// Private repository operations (SPEC §10.2 clone setup, §10.3 preflight,
// §10.4–§10.5 sync operations, §10.6 empty remote). No `vscode` import —
// this file must stay portable. The heavier git flows live in
// `private-repo-ops.ts`; this class keeps the state and the public API.
// Hard rule 9: git is always started with spawn and an argument array.
// Hard rule 7: no stderr, URLs with credentials, or file content in errors.

import * as fsp from "node:fs/promises";
import * as path from "node:path";
import { BlockReason } from "../core/types";
import { fail, runGit, validateRemoteUrl } from "./git";
import { isBranchName } from "./branches";
import { cloneWorkingTree } from "./windows-checkout";
import {
  applyCloneSetup,
  initializeEmptyRemote,
  backupAndDiscard,
  fetchAndFastForward,
  commitPaths,
  push,
  undoRunCommit,
  readFile,
  listFiles,
  type BlockedResult,
} from "./private-repo-ops";

/** Clone gets the long timeout (SPEC §10.1). */
const CLONE_TIMEOUT_MS = 300_000;
const FETCH_TIMEOUT_MS = 300_000;

export interface GitIdentity {
  name: string;
  email: string;
}

export class PrivateRepo {
  private readonly dir: string;
  private readonly branch: string;

  constructor(dir: string, branch: string) {
    this.dir = dir;
    this.branch = branch;
  }

  /** Absolute path of the clone's working directory. */
  get repoDir(): string {
    return this.dir;
  }

  /** The default branch this repository works on. */
  get branchName(): string {
    return this.branch;
  }

  /** True when a git clone already exists at `dir`. */
  async isCloned(): Promise<boolean> {
    try {
      await fsp.access(path.join(this.dir, ".git"));
      return true;
    } catch {
      return false;
    }
  }

  /** Check the existing clone and its configured origin without contacting the remote. */
  async isConnectedTo(expectedUrl: string): Promise<boolean> {
    return Boolean(expectedUrl) && (await this.isCloned()) && (await this.originUrl()) === expectedUrl;
  }

  async checkedOutBranch(): Promise<string | undefined> {
    const result = await runGit(["symbolic-ref", "--quiet", "HEAD"], { cwd: this.dir });
    const ref = result.stdout.trim();
    const prefix = "refs/heads/";
    return result.code === 0 && ref.startsWith(prefix) ? ref.slice(prefix.length) : undefined;
  }

  /**
   * Connects to `url`: clones when no clone exists (or re-applies setup when
   * one does), applies the §10.2 clone setup, and initializes an empty
   * remote per §10.6.
   *
   * `identity` is used only when neither `user.name` nor `user.email`
   * resolves; the UI layer asks the user once (SPEC §10.2) and passes the
   * answer here, where it is stored in the clone's local config.
   */
  async connect(url: string, identity?: GitIdentity): Promise<void> {
    validateRemoteUrl(url); // throws GitError(kind:'failed') when invalid
    if (!(await isBranchName(this.branch))) fail("Invalid configuration branch");
    if (await this.isCloned()) {
      await applyCloneSetup(this, identity);
      return;
    }
    const parent = path.dirname(this.dir);
    await fsp.mkdir(parent, { recursive: true });
    const staging = await fsp.mkdtemp(path.join(parent, "repo-connect-"));
    try {
      const clone = new PrivateRepo(path.join(staging, "repo"), this.branch);
      await cloneWorkingTree(url, clone.repoDir, CLONE_TIMEOUT_MS, this.branch);
      await applyCloneSetup(clone, identity);
      await initializeEmptyRemote(clone, url, identity);
      await fsp.rename(clone.repoDir, this.dir);
    } finally {
      await fsp.rm(staging, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
    }
  }

  /**
   * Runs the §10.3 preflight checks in the exact order the SPEC defines and
   * returns the first failing reason; `undefined` when everything passes.
   */
  async preflight(expectedUrl: string): Promise<BlockReason | undefined> {
    // 1. `repo/.git` exists and the origin URL equals the setting.
    if (!(await this.isConnectedTo(expectedUrl))) return "not-connected";

    // 2. No merge/rebase in progress in the git dir.
    for (const marker of ["MERGE_HEAD", "rebase-merge", "rebase-apply"]) {
      if (await this.pathExists(path.join(this.dir, ".git", marker))) {
        return "clone-busy";
      }
    }

    // 3. The current branch is the default branch.
    if (await this.checkedOutBranch() !== this.branch) {
      return "clone-wrong-branch";
    }

    // 4. The working tree is clean.
    const status = await runGit(["status", "--porcelain"], { cwd: this.dir });
    if (status.code !== 0 || status.stdout.trim() !== "") {
      return "clone-dirty";
    }

    // 5. After fetch: no commits ahead of origin/<branch>.
    const fetch = await runGit(["fetch", "origin", this.branch], {
      cwd: this.dir,
      timeoutMs: FETCH_TIMEOUT_MS,
    });
    if (fetch.code !== 0) {
      // Auth failures are recognizable without echoing stderr (hard rule 7).
      const looksAuth =
        /authenticat|401|403|permission denied|could not read username|invalid credentials/i.test(
          fetch.stderr
        );
      return looksAuth ? "auth" : "offline";
    }
    const ahead = await runGit(
      ["rev-list", "--count", `origin/${this.branch}..HEAD`],
      { cwd: this.dir }
    );
    if (ahead.code !== 0) return "offline";
    return ahead.stdout.trim() === "0" ? undefined : "clone-unpushed";
  }

  /**
   * "Back up and discard" (§10.3): copies every dirty file into
   * `backupDir` (repo-relative layout), then restores the clone to a clean
   * state without `reset --hard` or `git clean` (hard rules 3 and 4).
   */
  async backupAndDiscard(backupDir: string): Promise<void> {
    return backupAndDiscard(this, backupDir);
  }

  /** §10.4: fetch + fast-forward; returns the new HEAD or a blocked result. */
  fetchAndFastForward(): Promise<string | BlockedResult> {
    return fetchAndFastForward(this);
  }

  /** §10.4: add + commit the given repo paths; null when nothing to commit. */
  commitPaths(paths: string[], message: string): Promise<string | null> {
    return commitPaths(this, paths, message);
  }

  /** §10.4: push the branch; `ok`, `rejected` or `error`. */
  push(): Promise<"ok" | "rejected" | "error"> {
    return push(this);
  }

  /**
   * §10.5: undo a run commit via the guarded `git reset --hard`
   * (the only call site, hard rule 4). Blocked when a guard fails.
   */
  undoRunCommit(T: string, runCommit: string): Promise<void | BlockedResult> {
    return undoRunCommit(this, T, runCommit);
  }

  /** Reads a clone file (repo-relative path); undefined when missing. */
  readFile(repoPath: string): Promise<Uint8Array | undefined> {
    return readFile(this, repoPath);
  }

  /** Lists files of a clone directory; repo-relative `/` paths. */
  listFiles(dirRepoPath: string): Promise<string[]> {
    return listFiles(this, dirRepoPath);
  }

  // --- internals -------------------------------------------------------

  /** The origin URL as stored in the clone, or undefined. */
  private async originUrl(): Promise<string | undefined> {
    const r = await runGit(["config", "--get", "remote.origin.url"], {
      cwd: this.dir,
    });
    return r.code === 0 ? r.stdout.trim() : undefined;
  }

  private async pathExists(p: string): Promise<boolean> {
    try {
      await fsp.access(p);
      return true;
    } catch {
      return false;
    }
  }
}
