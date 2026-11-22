import { describe, it, expect } from "vitest";
import * as fsp from "node:fs/promises";
import * as path from "node:path";
import { tempDir } from "../helpers/temp";
import { createRemote, rawClone } from "../helpers/remote";

describe("test helpers", () => {
  it("tempDir returns fresh, existing directories", async () => {
    const a = await tempDir();
    const b = await tempDir();
    expect(a).not.toBe(b);
    await fsp.access(a);
    await fsp.access(b);
  });

  it("createRemote makes a bare repo with branch main and the initial commit", async () => {
    const remote = await createRemote();
    const c = await rawClone(remote);
    expect(await c.head()).toMatch(/^[0-9a-f]{40}$/);
    const pacm = JSON.parse(
      await fsp.readFile(path.join(c.dir, "pacm.json"), "utf8")
    ) as { version: number };
    expect(pacm.version).toBe(1);
    expect(await fsp.readFile(path.join(c.dir, ".gitattributes"), "utf8")).toBe(
      "* -text\n"
    );
  });

  it("clone A can push and clone B can pull through the bare remote", async () => {
    const remote = await createRemote();
    const a = await rawClone(remote);
    const b = await rawClone(remote);
    expect(await a.head()).toBe(await b.head());

    await a.write("notes/a.txt", "from A\n");
    const commitA = await a.commitAll("A adds notes");
    await a.push();
    await b.pull();

    expect(await b.head()).toBe(commitA);
    expect(await fsp.readFile(path.join(b.dir, "notes/a.txt"), "utf8")).toBe(
      "from A\n"
    );
  });

  it("clone B can push and clone A can pull through the bare remote", async () => {
    const remote = await createRemote();
    const a = await rawClone(remote);
    const b = await rawClone(remote);

    await b.write("notes/b.txt", "from B\n");
    const commitB = await b.commitAll("B adds notes");
    await b.push();
    await a.pull();

    expect(await a.head()).toBe(commitB);
    expect(await fsp.readFile(path.join(a.dir, "notes/b.txt"), "utf8")).toBe(
      "from B\n"
    );
  });
});
