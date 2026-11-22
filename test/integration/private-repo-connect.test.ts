// T09 integration tests (SPEC §10.2, §10.3, §10.6): PrivateRepo connect,
// preflight and backupAndDiscard. Local-only: remotes are local bare
// repositories (hard rule 10), all git via runGit argument arrays (hard rule 9).

import { describe, it, expect } from "vitest";
import * as fsp from "node:fs/promises";
import * as path from "node:path";
import { runGit } from "../../src/git/git";
import { PrivateRepo } from "../../src/git/private-repo";
import { tempDir } from "../helpers/temp";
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

async function localConfig(cwd: string, key: string): Promise<string | undefined> {
  const result = await runGit(["config", "--get", key], { cwd });
  return result.code === 0 ? result.stdout.trim() : undefined;
}

async function createEmptyRemote(): Promise<string> {
  const base = await tempDir("pacm-empty-");
  const bare = path.join(base, "remote.git");
  await fsp.mkdir(bare, { recursive: true });
  await gitIn(["init", "--bare", "--initial-branch=main"], bare);
  return bare;
}

describe("PrivateRepo.connect", () => {
  it("clones a prepared remote and applies the clone setup (SPEC §10.2)", async () => {
    const remote = await createRemote();
    const base = await tempDir("pacm-connect-");
    const dir = path.join(base, "repo");
    const repo = new PrivateRepo(dir, "main");

    await repo.connect(remote);

    await fsp.access(path.join(dir, ".git"));
    expect(await localConfig(dir, "remote.origin.url")).toBe(remote);
    expect(await localConfig(dir, "core.autocrlf")).toBe("false");
    expect(await localConfig(dir, "core.longpaths")).toBe("true");
    expect(await localConfig(dir, "commit.gpgsign")).toBe("false");
    // The clone sits at the initial commit of the remote's main branch.
    expect(await gitIn(["rev-parse", "HEAD"], dir)).toBe(
      await gitIn(["rev-parse", "main"], remote)
    );
    expect(await fsp.readFile(path.join(dir, "pacm.json"), "utf8")).toBe(
      '{"version": 1}\n'
    );
  });

  it("connects to an empty bare remote and initializes it (SPEC §10.6)", async () => {
    const remote = await createEmptyRemote();
    const base = await tempDir("pacm-empty-connect-");
    const dir = path.join(base, "repo");
    const repo = new PrivateRepo(dir, "main");

    await repo.connect(remote);

    // The bare remote now has a main branch with the initial commit.
    expect(await gitIn(["rev-parse", "main"], remote)).toMatch(
      /^[0-9a-f]{40}$/
    );
    expect(await gitIn(["rev-parse", "HEAD"], dir)).toBe(
      await gitIn(["rev-parse", "main"], remote)
    );
    const other = await rawClone(remote);
    expect(
      JSON.parse(
        await fsp.readFile(path.join(other.dir, "pacm.json"), "utf8")
      ).version
    ).toBe(1);
    expect(await fsp.readFile(path.join(other.dir, ".gitattributes"), "utf8")).toBe(
      "* -text\n"
    );
  });

  it("rejects an invalid remote URL (credentials in URL)", async () => {
    const base = await tempDir("pacm-bad-url-");
    const repo = new PrivateRepo(path.join(base, "repo"), "main");
    await expect(
      repo.connect("https://user:secret@host/r.git")
    ).rejects.toMatchObject({ name: "GitError", kind: "failed" });
    // No clone was created.
    await expect(fsp.access(path.join(base, "repo"))).rejects.toThrow();
  });
});

describe("PrivateRepo.preflight (SPEC §10.3 order)", () => {
  it("returns undefined when every check passes", async () => {
    const remote = await createRemote();
    const c = await rawClone(remote);
    const repo = new PrivateRepo(c.dir, "main");
    expect(await repo.preflight(remote)).toBeUndefined();
  });

  it("not-connected when the clone is missing", async () => {
    const remote = await createRemote();
    const base = await tempDir("pacm-missing-");
    const repo = new PrivateRepo(path.join(base, "no-such-clone"), "main");
    expect(await repo.preflight(remote)).toBe("not-connected");
  });

  it("not-connected when the origin URL differs from the expected URL", async () => {
    const remote = await createRemote();
    const c = await rawClone(remote);
    const repo = new PrivateRepo(c.dir, "main");
    expect(await repo.preflight("https://example.invalid/other.git")).toBe(
      "not-connected"
    );
  });

  it("clone-busy when MERGE_HEAD is present in the git dir", async () => {
    const remote = await createRemote();
    const c = await rawClone(remote);
    await fsp.writeFile(path.join(c.dir, ".git", "MERGE_HEAD"), "abc\n");
    const repo = new PrivateRepo(c.dir, "main");
    expect(await repo.preflight(remote)).toBe("clone-busy");
  });

  it("clone-busy when rebase-merge is present in the git dir", async () => {
    const remote = await createRemote();
    const c = await rawClone(remote);
    await fsp.mkdir(path.join(c.dir, ".git", "rebase-merge"), {
      recursive: true,
    });
    const repo = new PrivateRepo(c.dir, "main");
    expect(await repo.preflight(remote)).toBe("clone-busy");
  });

  it("clone-busy when rebase-apply is present in the git dir", async () => {
    const remote = await createRemote();
    const c = await rawClone(remote);
    await fsp.mkdir(path.join(c.dir, ".git", "rebase-apply"), {
      recursive: true,
    });
    const repo = new PrivateRepo(c.dir, "main");
    expect(await repo.preflight(remote)).toBe("clone-busy");
  });

  it("clone-wrong-branch when the current branch is not the default branch", async () => {
    const remote = await createRemote();
    const c = await rawClone(remote);
    await gitIn(["checkout", "-b", "feature"], c.dir);
    const repo = new PrivateRepo(c.dir, "main");
    expect(await repo.preflight(remote)).toBe("clone-wrong-branch");
  });

  it("clone-dirty when an untracked file is present", async () => {
    const remote = await createRemote();
    const c = await rawClone(remote);
    await c.write("stray.txt", "not committed\n");
    const repo = new PrivateRepo(c.dir, "main");
    expect(await repo.preflight(remote)).toBe("clone-dirty");
  });

  it("clone-dirty when a tracked file is modified", async () => {
    const remote = await createRemote();
    const c = await rawClone(remote);
    await fsp.writeFile(
      path.join(c.dir, "pacm.json"),
      '{"version": 1, "dirty": true}\n'
    );
    const repo = new PrivateRepo(c.dir, "main");
    expect(await repo.preflight(remote)).toBe("clone-dirty");
  });

  it("clone-unpushed when local commits are ahead of origin", async () => {
    const remote = await createRemote();
    const c = await rawClone(remote);
    await c.write("notes/local.txt", "local only\n");
    await c.commitAll("local commit");
    // NOT pushed.
    const repo = new PrivateRepo(c.dir, "main");
    expect(await repo.preflight(remote)).toBe("clone-unpushed");
  });
});

describe("PrivateRepo.backupAndDiscard", () => {
  it("copies dirty files into the backup dir, then restores a clean clone", async () => {
    const remote = await createRemote();
    const c = await rawClone(remote);

    const dirtyPacm = '{"version": 1, "dirty": true}\n';
    await fsp.writeFile(path.join(c.dir, "pacm.json"), dirtyPacm);
    await c.write("notes/dirty.txt", "dirty content\n");

    const backupBase = await tempDir("pacm-backup-");
    const backupDir = path.join(backupBase, "backups", "_clone", "run-1");
    const repo = new PrivateRepo(c.dir, "main");
    await repo.backupAndDiscard(backupDir);

    // Dirty content was backed up with the repo-relative layout.
    expect(
      await fsp.readFile(path.join(backupDir, "pacm.json"), "utf8")
    ).toBe(dirtyPacm);
    expect(
      await fsp.readFile(
        path.join(backupDir, "notes", "dirty.txt"),
        "utf8"
      )
    ).toBe("dirty content\n");

    // The clone is clean again: empty status, tracked file restored,
    // untracked file removed.
    expect(await gitIn(["status", "--porcelain"], c.dir)).toBe("");
    expect(await fsp.readFile(path.join(c.dir, "pacm.json"), "utf8")).toBe(
      '{"version": 1}\n'
    );
    await expect(
      fsp.access(path.join(c.dir, "notes", "dirty.txt"))
    ).rejects.toThrow();
    expect(await c.head()).toBe(await gitIn(["rev-parse", "main"], remote));
  });
});
