import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, it } from "vitest";
import { listRemoteBranches, isBranchName } from "../../src/git/branches";
import { runGit } from "../../src/git/git";
import { PrivateRepo } from "../../src/git/private-repo";
import { createRemote, rawClone } from "../helpers/remote";
import { tempDir } from "../helpers/temp";

async function git(cwd: string, ...args: string[]): Promise<string> {
  const result = await runGit(args, { cwd });
  expect(result.code).toBe(0);
  return result.stdout.trim();
}

it("lists and checks out a selected non-default branch, including its tracking ref", async () => {
  const remote = await createRemote();
  const seed = await rawClone(remote);
  const branch = "team/ai-rules";
  await git(seed.dir, "switch", "-c", branch);
  await seed.write("branch-specific.txt", "rules\n");
  const revision = await seed.commitAll("seed the configuration branch");
  await git(seed.dir, "push", "-u", "origin", branch);
  expect(await listRemoteBranches(remote)).toEqual(["main", branch]);

  const dir = join(await tempDir(), "clone");
  const repo = new PrivateRepo(dir, branch);
  await repo.connect(remote);

  expect(await git(dir, "branch", "--show-current")).toBe(branch);
  expect(await git(dir, "rev-parse", "--abbrev-ref", "@{upstream}")).toBe(`origin/${branch}`);
  expect(await git(dir, "rev-parse", "HEAD")).toBe(revision);
  expect(await readFile(join(dir, "branch-specific.txt"), "utf8")).toBe("rules\n");
  expect(await repo.preflight(remote)).toBeUndefined();
});

it("initializes only the explicitly selected branch of an empty remote", async () => {
  const base = await tempDir();
  const remote = join(base, "remote.git");
  await mkdir(remote);
  await git(remote, "init", "--bare", "--initial-branch=main");
  expect(await listRemoteBranches(remote)).toEqual([]);

  const dir = join(base, "clone");
  const branch = "settings/team";
  await new PrivateRepo(dir, branch).connect(remote, { name: "Test", email: "test@example.com" });

  expect(await listRemoteBranches(remote)).toEqual([branch]);
  expect(await git(dir, "branch", "--show-current")).toBe(branch);
  expect(await readFile(join(dir, "pacm.json"), "utf8")).toBe('{"version": 1}\n');
});

it("leaves no clone or remote change when a populated repository lacks the selected branch", async () => {
  const remote = await createRemote();
  const dir = join(await tempDir(), "clone");
  const revision = await git(remote, "rev-parse", "main");

  await expect(new PrivateRepo(dir, "missing").connect(remote)).rejects.toThrow("does not exist");
  expect(await new PrivateRepo(dir, "main").isCloned()).toBe(false);
  expect(await listRemoteBranches(remote)).toEqual(["main"]);
  expect(await git(remote, "rev-parse", "main")).toBe(revision);
  await new PrivateRepo(dir, "main").connect(remote);
});

it("validates branch names as literal refs", async () => {
  expect(await isBranchName("main")).toBe(true);
  expect(await isBranchName("team/ai-rules")).toBe(true);
  for (const branch of ["-flag", "HEAD", "a..b", "@{-1}", "has space", ""]) {
    expect(await isBranchName(branch)).toBe(false);
  }
});
