// Test helpers (T08 / SPEC §15): a LOCAL bare git remote (no network, hard
// rule 10) with branch `main` and one initial commit containing `pacm.json`
// and `.gitattributes`, plus raw clones with convenience helpers. All git
// commands go through runGit — spawn with an argument array (hard rule 9),
// never a shell string.

import * as fsp from "node:fs/promises";
import * as path from "node:path";
import { runGit } from "../../src/git/git";
import { tempDir } from "./temp";

const USER_NAME = "PACM Test";
const USER_EMAIL = "pacm-test@example.com";

/** Runs a git command and returns stdout; throws a generic error on failure. */
async function git(args: string[], cwd: string): Promise<string> {
  const result = await runGit(args, { cwd });
  if (result.code !== 0) {
    // Deliberately generic: never embed stderr in the message (hard rule 7).
    throw new Error(`git ${args.join(" ")} failed (exit ${result.code})`);
  }
  return result.stdout;
}

async function headAt(cwd: string): Promise<string> {
  return (await git(["rev-parse", "HEAD"], cwd)).trim();
}

/**
 * Creates a local bare repository in a fresh temp dir, with branch `main`
 * and one initial commit containing `pacm.json` (`{"version": 1}`) and
 * `.gitattributes` (`* -text`), as the SPEC §3 layout requires. Returns the
 * path of the bare repository; the temp dir is auto-removed after the test.
 */
export async function createRemote(prefix = "pacm-remote-"): Promise<string> {
  const base = await tempDir(prefix);
  const bare = path.join(base, "remote.git");
  await fsp.mkdir(bare, { recursive: true });
  await git(["init", "--bare", "--initial-branch=main"], bare);
  await git(["config", "user.name", USER_NAME], bare);
  await git(["config", "user.email", USER_EMAIL], bare);

  // Seed the initial commit from a throwaway working clone of the empty repo.
  const seed = path.join(base, "seed");
  await git(["clone", bare, "seed"], base);
  await git(["symbolic-ref", "HEAD", "refs/heads/main"], seed);
  await git(["config", "user.name", USER_NAME], seed);
  await git(["config", "user.email", USER_EMAIL], seed);
  await fsp.writeFile(path.join(seed, "pacm.json"), '{"version": 1}\n');
  await fsp.writeFile(path.join(seed, ".gitattributes"), "* -text\n");
  await git(["add", "pacm.json", ".gitattributes"], seed);
  await git(["commit", "-m", "pacm: initialize repository"], seed);
  await git(["push", "-u", "origin", "main"], seed);
  await fsp.rm(seed, { recursive: true, force: true });
  return bare;
}

export interface RawClone {
  /** Working directory of the clone. */
  dir: string;
  /** Writes a file at a POSIX-style repo-relative path, creating parents. */
  write(dest: string, text: string): Promise<void>;
  /** `git add -A` + commit; returns the new HEAD sha. */
  commitAll(message: string): Promise<string>;
  /** Pushes the current branch to origin. */
  push(): Promise<void>;
  /** Pulls from origin, fast-forward only. */
  pull(): Promise<void>;
  /** The current HEAD sha. */
  head(): Promise<string>;
}

/**
 * Clones the bare remote into a fresh temp dir (auto-removed after the
 * test). `user.name` and `user.email` are set in the clone so commits work
 * without any global git config.
 */
export async function rawClone(
  remote: string,
  prefix = "pacm-clone-"
): Promise<RawClone> {
  const base = await tempDir(prefix);
  const dir = path.join(base, "work");
  await git(["clone", remote, "work"], base);
  await git(["config", "user.name", USER_NAME], dir);
  await git(["config", "user.email", USER_EMAIL], dir);

  return {
    dir,
    async write(dest, text) {
      const p = path.join(dir, ...dest.split("/"));
      await fsp.mkdir(path.dirname(p), { recursive: true });
      await fsp.writeFile(p, text);
    },
    async commitAll(message) {
      await git(["add", "-A"], dir);
      await git(["commit", "-m", message], dir);
      return headAt(dir);
    },
    async push() {
      await git(["push"], dir);
    },
    async pull() {
      await git(["pull", "--ff-only"], dir);
    },
    async head() {
      return headAt(dir);
    },
  };
}
