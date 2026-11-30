import { expect, it } from "vitest";
import { clientGitReady } from "../../src/git/client-state";
import { runGit } from "../../src/git/git";
import { createRemote, rawClone } from "../helpers/remote";

it("validates the actual checkout after a terminal fast-forward and waits during Git conflicts", async () => {
  const remote = await createRemote();
  const writer = await rawClone(remote);
  const client = await rawClone(remote);
  const initial = await client.head();
  await writer.write("project.txt", "upstream\n");
  const advance = await writer.commitAll("Upstream update");
  await writer.push();
  await client.pull();
  expect(await clientGitReady(client.dir, "main", initial)).toBe(false);
  expect(await clientGitReady(client.dir, "main", advance)).toBe(true);
  expect(await clientGitReady(client.dir, "other", advance)).toBe(false);

  await client.write("project.txt", "client change\n");
  const diverged = await client.commitAll("Client update");
  await writer.write("project.txt", "other upstream change\n");
  await writer.commitAll("Upstream divergence");
  await writer.push();
  expect((await runGit(["pull", "--no-rebase"], { cwd: client.dir })).code).not.toBe(0);
  expect(await clientGitReady(client.dir, "main", diverged)).toBe(false);
});
