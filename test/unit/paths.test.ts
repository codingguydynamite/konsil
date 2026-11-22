import { describe, it, expect, beforeEach, afterEach } from "vitest";
import * as os from "node:os";
import * as fsp from "node:fs/promises";
import * as path from "node:path";
import {
  validateDestPath,
  resolveInside,
  isSymlink,
  toPosix,
  hasCaseCollision,
} from "../../src/core/paths";
import { PathError } from "../../src/core/types";

describe("validateDestPath", () => {
  const bad: Array<[string, string]> = [
    ["dotdot segment", "../x"],
    ["absolute", "/abs"],
    ["drive letter", "C:\\x"],
    ["backslash", "a\\b"],
    ["empty segment", "a//b"],
    [".git segment", ".git/config"],
    [".git any case", ".GIT/x"],
    ["reserved name", "CON.md"],
    ["trailing dot", "a./b"],
    ["trailing space", "foo /b"],
    ["empty string", ""],
    ["reserved no extension", "nul"],
  ];

  for (const [name, input] of bad) {
    it(`rejects ${name}`, () => {
      expect(() => validateDestPath(input)).toThrow(PathError);
    });
  }

  it("rejects a path containing a NUL byte", () => {
    const input = "a" + String.fromCharCode(0) + "b";
    expect(() => validateDestPath(input)).toThrow(PathError);
  });

  it("accepts a valid nested path and returns it unchanged", () => {
    expect(validateDestPath("a/b/c.txt")).toBe("a/b/c.txt");
  });
});

describe("toPosix", () => {
  it("converts backslashes to forward slashes", () => {
    expect(toPosix("a\\b\\c")).toBe("a/b/c");
  });
});

describe("hasCaseCollision", () => {
  it("detects a case-only collision", () => {
    const hit = hasCaseCollision(["Agents.md", "AGENTS.md"]);
    expect(hit).toContain("Agents.md");
    expect(hit).toContain("AGENTS.md");
  });

  it("returns nothing when there is no collision", () => {
    expect(hasCaseCollision(["a.md", "b.md"])).toEqual([]);
  });
});

describe("isSymlink", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await fsp.mkdtemp(path.join(os.tmpdir(), "pai-islink-"));
  });
  afterEach(async () => {
    await fsp.rm(dir, { recursive: true, force: true });
  });

  it("is false for a regular file", async () => {
    const f = path.join(dir, "file.txt");
    await fsp.writeFile(f, "x");
    expect(await isSymlink(f)).toBe(false);
  });

  it("is false for a missing path", async () => {
    expect(await isSymlink(path.join(dir, "nope"))).toBe(false);
  });
});

describe("resolveInside", () => {
  let root: string;
  let outside: string;
  beforeEach(async () => {
    root = await fsp.mkdtemp(path.join(os.tmpdir(), "pai-root-"));
    outside = await fsp.mkdtemp(path.join(os.tmpdir(), "pai-out-"));
  });
  afterEach(async () => {
    await fsp.rm(root, { recursive: true, force: true });
    await fsp.rm(outside, { recursive: true, force: true });
  });

  it("resolves a valid nested path inside root", async () => {
    const r = await resolveInside(root, "a/b/c.txt");
    expect(path.relative(root, r)).toBe(path.join("a", "b", "c.txt"));
  });

  it("rejects a path whose parent directory is a symlink pointing outside root", async () => {
    const link = path.join(root, "link");
    const type = process.platform === "win32" ? "junction" : "dir";
    await fsp.symlink(outside, link, type);
    await expect(resolveInside(root, "link/file.txt")).rejects.toThrow(
      PathError
    );
  });
});
