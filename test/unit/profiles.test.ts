import * as fs from "node:fs/promises";
import * as path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { effectiveFiles, listProfiles, profileExists, readProfile, writeNewProfile } from "../../src/core/profiles";
import { tempDir } from "../helpers/temp";

describe("profiles", () => {
  let repo: string;
  beforeEach(async () => { repo = await tempDir(); });

  async function file(id: string, dest: string) {
    const target = path.join(repo, "profiles", id, "files", dest);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, "fixture");
  }

  it("discovers profiles by manifest and preserves an existing manifest", async () => {
    expect(await listProfiles(repo)).toEqual([]);
    await file("unfinished", "AGENTS.md");
    expect(await profileExists(repo, "unfinished")).toBe(false);
    expect(await writeNewProfile(repo, "client", "Client", [])).toEqual(["profiles/client/profile.json"]);
    await expect(writeNewProfile(repo, "client", "Replacement", [])).rejects.toThrow();
    expect(await readProfile(repo, "client")).toEqual({ version: 1, description: "Client", extends: [] });
    expect(await listProfiles(repo)).toEqual(["client"]);
    expect(await effectiveFiles(repo, "client")).toEqual([]);
  });

  it("layers parents in order, then own files, retaining each winning origin and path", async () => {
    await writeNewProfile(repo, "shared", "", []);
    await writeNewProfile(repo, "team", "", []);
    await writeNewProfile(repo, "client", "", ["shared", "team"]);
    for (const id of ["shared", "team"]) {
      await file(id, "AGENTS.md");
      await file(id, ".claude/rules.md");
    }
    await file("client", "AGENTS.md");
    expect(await effectiveFiles(repo, "client")).toEqual([
      { dest: ".claude/rules.md", origin: "team", repoPath: "profiles/team/files/.claude/rules.md" },
      { dest: "AGENTS.md", origin: "client", repoPath: "profiles/client/files/AGENTS.md" },
    ]);
  });

  it.each(["../escape", "Upper", "-first", "a".repeat(64)])("rejects invalid id %s", async id => {
    await expect(writeNewProfile(repo, id, "", [])).rejects.toThrow();
    await expect(profileExists(repo, id)).rejects.toThrow();
  });

  it("rejects missing parents and multiple inheritance levels before creating a manifest", async () => {
    await expect(writeNewProfile(repo, "client", "", ["missing"])).rejects.toThrow();
    await writeNewProfile(repo, "base", "", []);
    await writeNewProfile(repo, "team", "", ["base"]);
    await expect(writeNewProfile(repo, "client", "", ["team"])).rejects.toThrow();
    expect(await profileExists(repo, "client")).toBe(false);
  });

  it("checks inherited references when reading a repository manifest", async () => {
    await writeNewProfile(repo, "client", "", []);
    const manifest = path.join(repo, "profiles/client/profile.json");
    for (const parent of ["missing", "../escape", "client"]) {
      await fs.writeFile(manifest, JSON.stringify({ version: 1, description: "", extends: [parent] }));
      await expect(effectiveFiles(repo, "client")).rejects.toThrow();
    }
    await fs.writeFile(manifest, '{"version":2}');
    await expect(readProfile(repo, "client")).rejects.toThrow();
  });

  it("rejects a case-only collision between layers", async () => {
    await writeNewProfile(repo, "base", "", []);
    await writeNewProfile(repo, "client", "", ["base"]);
    await file("base", "AGENTS.md");
    await file("client", "agents.md");
    await expect(effectiveFiles(repo, "client")).rejects.toThrow();
  });

  it("refuses to publish a profile whose parents collide", async () => {
    await writeNewProfile(repo, "one", "", []);
    await writeNewProfile(repo, "two", "", []);
    await file("one", "README.md");
    await file("two", "readme.md");
    await expect(writeNewProfile(repo, "client", "", ["one", "two"])).rejects.toThrow();
    expect(await profileExists(repo, "client")).toBe(false);
  });

  it("rejects invalid destination paths in the file tree", async () => {
    await writeNewProfile(repo, "client", "", []);
    await file("client", ".git/config");
    await expect(effectiveFiles(repo, "client")).rejects.toThrow();
  });
});
