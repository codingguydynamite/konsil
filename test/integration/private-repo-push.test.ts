// T10 integration tests (SPEC §10.4, §10.5): PrivateRepo fetch, commit, push
// and undoRunCommit. Local-only: remotes are local bare repositories (hard
// rule 10), all git via runGit argument arrays (hard rule 9), no stderr in
// failure messages (hard rule 7).

import { describe, it, expect } from "vitest";
import * as fsp from "node:fs/promises";
import * as path from "node:path";
import { runGit } from "../../src/git/git";
import { PrivateRepo } from "../../src/git/private-repo";
import { createRemote, rawClone } from "../helpers/remote";

/** Runs a git command in `cwd`; returns trimmed stdout, throws on non-zero. */
async function gitIn(args: string[], cwd: string): Promise<string> {
  const result = await runGit(args, { cwd });
  if (result.code !== 0) {
    // No stderr in the message (hard rule 7).
    throw new Error(`git ${args.join(" ")} failed (exit ${result.code})`);
  }
  return result.stdout.trim();
}

describe("PrivateRepo.commitPaths (SPEC §10.4)", () => {
  it("commits the given paths and returns the new commit id", async () => {
    const remote = await createRemote();
    const c = await rawClone(remote);
    const repo = new PrivateRepo(c.dir, "main");

    await c.write("notes/AGENTS.md", "rules\n");
    const commit = await repo.commitPaths(["notes/AGENTS.md"], "add rules");

    expect(commit).toMatch(/^[0-9a-f]{40}$/);
    expect(await c.head()).toBe(commit);
    expect(
      await fsp.readFile(path.join(c.dir, "notes", "AGENTS.md"), "utf8")
    ).toBe("rules\n");
  });

  it("returns null when there is nothing to commit", async () => {
    const remote = await createRemote();
    const c = await rawClone(remote);
    const repo = new PrivateRepo(c.dir, "main");
    const before = await c.head();

    expect(await repo.commitPaths(["pacm.json"], "no change")).toBeNull();
    expect(await c.head()).toBe(before);
    expect(await gitIn(["status", "--porcelain"], c.dir)).toBe("");
  });
});

describe("PrivateRepo.push (SPEC §10.4)", () => {
  it("pushes a new commit to the remote and returns ok", async () => {
    const remote = await createRemote();
    const c = await rawClone(remote);
    const repo = new PrivateRepo(c.dir, "main");

    await c.write("AGENTS.md", "rules\n");
    const commit = await repo.commitPaths(["AGENTS.md"], "add rules");

    expect(await repo.push()).toBe("ok");
    expect(await gitIn(["rev-parse", "main"], remote)).toBe(commit);
  });

  it("returns rejected when another clone pushed first", async () => {
    const remote = await createRemote();
    // Both clones start from the same base commit so they can diverge.
    const other = await rawClone(remote);
    const c = await rawClone(remote);
    const repo = new PrivateRepo(c.dir, "main");

    await other.write("CLAUDE.md", "other\n");
    const otherCommit = await other.commitAll("other commit");
    await other.push();

    await c.write("AGENTS.md", "mine\n");
    const commit = await repo.commitPaths(["AGENTS.md"], "my commit");
    expect(commit).not.toBeNull();

    expect(await repo.push()).toBe("rejected");
    // The remote tip is still the other clone's commit.
    expect(await gitIn(["rev-parse", "main"], remote)).toBe(otherCommit);
    expect(await gitIn(["rev-parse", "main"], remote)).not.toBe(commit);
  });
});

describe("PrivateRepo.fetchAndFastForward (SPEC §10.4)", () => {
  it("fast-forwards to the remote tip and returns HEAD", async () => {
    const remote = await createRemote();
    const c = await rawClone(remote);
    const ahead = await rawClone(remote);
    await ahead.write("AGENTS.md", "remote change\n");
    const tip = await ahead.commitAll("remote commit");
    await ahead.push();

    const repo = new PrivateRepo(c.dir, "main");
    const head = await repo.fetchAndFastForward();

    expect(head).toBe(tip);
    expect(await c.head()).toBe(tip);
    expect(
      await fsp.readFile(path.join(c.dir, "AGENTS.md"), "utf8")
    ).toBe("remote change\n");
  });

  it("yields blocked/offline when the remote path has been deleted", async () => {
    const remote = await createRemote();
    const c = await rawClone(remote);
    const repo = new PrivateRepo(c.dir, "main");

    await fsp.rm(remote, { recursive: true, force: true });
    const result = await repo.fetchAndFastForward();

    expect(result).toMatchObject({ status: "blocked", reason: "offline" });
  });
});

describe("PrivateRepo.undoRunCommit (SPEC §10.5)", () => {
  it("resets HEAD to T when all guards hold", async () => {
    const remote = await createRemote();
    const c = await rawClone(remote);
    const repo = new PrivateRepo(c.dir, "main");
    const T = await c.head();

    await c.write("AGENTS.md", "run content\n");
    const runCommit = await repo.commitPaths(["AGENTS.md"], "run commit");
    expect(runCommit).not.toBeNull();

    expect(await repo.undoRunCommit(T, runCommit as string)).toBeUndefined();
    expect(await c.head()).toBe(T);
    await expect(
      fsp.access(path.join(c.dir, "AGENTS.md"))
    ).rejects.toThrow();
  });

  it("refuses when HEAD is not the runCommit", async () => {
    const remote = await createRemote();
    const c = await rawClone(remote);
    const repo = new PrivateRepo(c.dir, "main");
    const T = await c.head();

    await c.write("AGENTS.md", "first\n");
    const first = await repo.commitPaths(["AGENTS.md"], "first");
    await c.write("CLAUDE.md", "second\n");
    const second = await c.commitAll("second");

    const result = await repo.undoRunCommit(T, first as string);

    expect(result).toMatchObject({ status: "blocked", reason: "clone-unpushed" });
    // Nothing was reset: HEAD is still the second commit.
    expect(await c.head()).toBe(second);
  });

  it("refuses when the parent of runCommit is not T", async () => {
    const remote = await createRemote();
    const c = await rawClone(remote);
    const repo = new PrivateRepo(c.dir, "main");

    await c.write("AGENTS.md", "run content\n");
    const runCommit = await repo.commitPaths(["AGENTS.md"], "run commit");
    expect(runCommit).not.toBeNull();
    const bogusT = "0".repeat(40);

    const result = await repo.undoRunCommit(bogusT, runCommit as string);

    expect(result).toMatchObject({ status: "blocked", reason: "clone-unpushed" });
    expect(await c.head()).toBe(runCommit);
  });

  it("refuses when the working tree is dirty", async () => {
    const remote = await createRemote();
    const c = await rawClone(remote);
    const repo = new PrivateRepo(c.dir, "main");
    const T = await c.head();

    await c.write("AGENTS.md", "run content\n");
    const runCommit = await repo.commitPaths(["AGENTS.md"], "run commit");
    await c.write("stray.txt", "dirty\n"); // untracked, tree is dirty

    const result = await repo.undoRunCommit(T, runCommit as string);

    expect(result).toMatchObject({ status: "blocked", reason: "clone-unpushed" });
    expect(await c.head()).toBe(runCommit);
  });
});

describe("PrivateRepo file helpers", () => {
  it("readFile returns the bytes; listFiles returns repo-relative file paths", async () => {
    const remote = await createRemote();
    const c = await rawClone(remote);
    const repo = new PrivateRepo(c.dir, "main");

    const bytes = await repo.readFile("pacm.json");
    expect(bytes).toBeDefined();
    expect(new TextDecoder().decode(bytes as Uint8Array)).toBe('{"version": 1}\n');

    const files = await repo.listFiles("");
    expect(files).toContain("pacm.json");
    expect(files).toContain(".gitattributes");

    expect(await repo.readFile("notes/missing.txt")).toBeUndefined();
  });
});
