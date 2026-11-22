import { randomUUID } from "node:crypto";
import { readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, it } from "vitest";
import { runGit } from "../../src/git/git";
import { developer } from "../helpers/developer";
import { createRemote, rawClone } from "../helpers/remote";
import { tempDir } from "../helpers/temp";

const manifest = '{"version":1,"description":"","extends":[]}';
const profileDir = "profiles/main/files/";
const longPath = ".claude/" + Array.from({ length: 5 }, () => "instructions".repeat(4)).join("/") + "/guide.md";

async function git(cwd: string, ...args: string[]): Promise<string> {
  const answer = await runGit(args, { cwd });
  if (answer.code !== 0) throw new Error("Test setup failed running Git " + args[0]);
  return answer.stdout.trim();
}

async function remoteWithProfile() {
  const remote = await createRemote();
  const raw = await rawClone(remote);
  await raw.write("profiles/main/profile.json", manifest);
  await raw.commitAll("create profile");
  await raw.push();
  return { remote, raw };
}

it("round trips normalized text between two developers without rewriting CRLF-only differences", async () => {
  const { remote, raw } = await remoteWithProfile();
  const first = await developer("first", remote);
  await first.write("AGENTS.md", "one\r\ntwo\r\n");
  expect((await first.engine.sync(first.project, "sync")).status).toBe("synced");

  const second = await developer("second", remote);
  await second.pull();
  expect(await second.read("AGENTS.md")).toBe("one\ntwo\n");
  await second.write("AGENTS.md", "one\r\ntwo\r\n");
  expect((await second.engine.sync(second.project, "sync")).status).toBe("up-to-date");
  expect(await second.read("AGENTS.md")).toBe("one\r\ntwo\r\n");
  await raw.pull();
  expect(await readFile(join(raw.dir, profileDir, "AGENTS.md"), "utf8")).toBe("one\ntwo\n");
});

it("syncs a long nested destination and a Unicode file name", async () => {
  const { remote } = await remoteWithProfile();
  expect(longPath.length).toBeGreaterThan(200);
  const unicode = ".claude/zażółć.md";
  const first = await developer("first", remote);
  await first.write(longPath, "long path");
  await first.write(unicode, "zażółć");
  expect((await first.engine.sync(first.project, "sync")).status).toBe("synced");
  const second = await developer("second", remote);
  await second.pull();
  expect(await second.read(longPath)).toBe("long path");
  expect(await second.read(unicode)).toBe("zażółć");
});

it("treats an executable-bit-only change as unchanged content", async () => {
  const { remote, raw } = await remoteWithProfile();
  const path = profileDir + "AGENTS.md";
  await raw.write(path, "instructions\n");
  await raw.commitAll("instructions");
  await raw.push();
  const client = await developer("client", remote);
  await client.pull();
  const before = await stat(join(client.root, "AGENTS.md"));

  await git(raw.dir, "update-index", "--chmod=+x", "--", path);
  await git(raw.dir, "commit", "-m", "make executable");
  await raw.push();
  expect(await client.pull()).toMatchObject({ status: "up-to-date" });
  expect(await client.read("AGENTS.md")).toBe("instructions\n");
  const after = await stat(join(client.root, "AGENTS.md"));
  expect(after.mode).toBe(before.mode);
  expect(after.mtimeMs).toBe(before.mtimeMs);
});

async function publishReservedName(cwd: string) {
  // Build a tree through the object database so Windows never creates CON.md on disk.
  const scratch = await tempDir();
  async function object(kind: "tree" | "blob", bytes: Uint8Array) {
    const path = join(scratch, randomUUID());
    await writeFile(path, bytes);
    return git(cwd, "hash-object", "-w", "-t", kind, path);
  }
  function tree(entries: [string, string, string][]) {
    return object("tree", Buffer.concat(entries.flatMap(([mode, name, oid]) => [
      Buffer.from(mode + " " + name + "\0"),
      Buffer.from(oid, "hex"),
    ])));
  }
  const content = await object("blob", Buffer.from("remote instructions\n"));
  const profile = await git(cwd, "rev-parse", "HEAD:profiles/main/profile.json");
  const attributes = await git(cwd, "rev-parse", "HEAD:.gitattributes");
  const pacm = await git(cwd, "rev-parse", "HEAD:pacm.json");
  const files = await tree([["100644", "AGENTS.md", content], ["100644", "CON.md", content]]);
  const main = await tree([["40000", "files", files], ["100644", "profile.json", profile]]);
  const profiles = await tree([["40000", "main", main]]);
  const root = await tree([["100644", ".gitattributes", attributes], ["100644", "pacm.json", pacm], ["40000", "profiles", profiles]]);
  const parent = await git(cwd, "rev-parse", "HEAD");
  const commit = await git(cwd, "commit-tree", root, "-p", parent, "-m", "include reserved destination");
  await git(cwd, "push", "origin", commit + ":refs/heads/main");
}

it("skips a remote Windows device name on existing and fresh clones and continues syncing", async () => {
  const { remote, raw } = await remoteWithProfile();
  const existing = await developer("existing", remote);
  await existing.pull();
  await publishReservedName(raw.dir);

  expect(await existing.pull()).toMatchObject({ status: "pulled", skipped: ["CON.md"] });
  expect(await existing.read("AGENTS.md")).toBe("remote instructions\n");
  const fresh = await developer("fresh", remote);
  expect(await fresh.pull()).toMatchObject({ status: "pulled", skipped: ["CON.md"] });

  await existing.write("AGENTS.md", "approved edit\n");
  expect(await existing.engine.sync(existing.project, "sync")).toMatchObject({ status: "synced", skipped: ["CON.md"] });
  expect(await fresh.pull()).toMatchObject({ status: "pulled", skipped: ["CON.md"] });
  expect(await fresh.read("AGENTS.md")).toBe("approved edit\n");
});
