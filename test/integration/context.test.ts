import { mkdir, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, it } from "vitest";
import { collectContext, collectProjectContext } from "../../src/ai/context";
import { resolveWithAi } from "../../src/ai/resolve-conflict";
import { runGit } from "../../src/git/git";
import { FakeAiProvider } from "../helpers/fake-ai";
import { tempDir } from "../helpers/temp";

const settings = { includeProjectContext: true, maxContextTokens: 2000 };

it("collects only the listed candidates at the workspace root", async () => {
  const root = await tempDir();
  await writeFile(join(root, "package.json"), '{"name":"fixture-project"}');
  await writeFile(join(root, "go.mod"), "module fixture-app");
  await writeFile(join(root, "notes.md"), "omit this unrelated file");
  await mkdir(join(root, "subproject"));
  await writeFile(join(root, "subproject", "Cargo.toml"), "omit this nested candidate");

  const result = await collectContext(root, 4000, () => false);
  expect(result).toContain("package.json");
  expect(result).toContain('{"name":"fixture-project"}');
  expect(result).toContain("go.mod");
  expect(result).toContain("module fixture-app");
  expect(result).not.toContain("omit");
});

it("honors the client Git ignore rules from a nested workspace root", async () => {
  const client = await tempDir();
  const root = join(client, "workspace");
  expect((await runGit(["init", "--quiet"], { cwd: client })).code).toBe(0);
  await mkdir(root);
  await writeFile(join(client, ".gitignore"), "/workspace/pom.xml\n");
  await writeFile(join(root, "pom.xml"), "ignore this candidate");
  await writeFile(join(root, "go.mod"), "collect this candidate");

  const result = await collectProjectContext(root, settings);
  expect(result).toContain("collect this candidate");
  expect(result).not.toContain("pom.xml");
  expect(result).not.toContain("ignore this candidate");
});

it("excludes a candidate that is a symlink", async () => {
  const root = await tempDir();
  const outside = await tempDir();
  const secret = join(outside, "file.txt");
  const candidate = join(root, "README.md");
  await writeFile(secret, "omit linked content");
  await symlink(secret, candidate, "file").catch(async (error: NodeJS.ErrnoException) => {
    if (process.platform !== "win32" || error.code !== "EPERM") throw error;
    await symlink(outside, candidate, "junction");
  });

  expect(await collectContext(root, 4000, () => false)).toBe("");
});

it("excludes files that trip the secret scan or meet the size limit", async () => {
  const root = await tempDir();
  await writeFile(join(root, "package.json"), '{"token":"ghp_' + "a".repeat(36) + '"}');
  await writeFile(join(root, "pom.xml"), "X".repeat(50_000));
  await writeFile(join(root, "go.mod"), "collect this candidate");

  const result = await collectContext(root, 400_000, () => false);
  expect(result).toContain("go.mod");
  expect(result).not.toContain("package.json");
  expect(result).not.toContain("pom.xml");
});

it("includes no more than the first 200 README lines", async () => {
  const root = await tempDir();
  const readme = Array.from({ length: 202 }, (_, index) => "readme line " + (index + 1)).join("\r\n");
  await writeFile(join(root, "README.md"), readme);

  const result = await collectContext(root, 400_000, () => false);
  expect(result).toContain("readme line 200");
  expect(result).not.toContain("readme line 201");
});

it("caps labelled context at a quarter of the character budget", async () => {
  const root = await tempDir();
  await writeFile(join(root, "package.json"), '{"name":"' + "fixture".repeat(20) + '"}');
  await writeFile(join(root, "go.mod"), "module fixture-app");

  const result = await collectContext(root, 103, () => false);
  expect(result).toContain("package.json");
  expect(result.length).toBeGreaterThan("package.json".length);
  expect(result.length).toBeLessThanOrEqual(25);
});

it.each([true, false])("adds a tagged context block only when enabled (%s)", async (enabled) => {
  const root = await tempDir();
  await writeFile(join(root, "go.mod"), "module context-information");
  const ai = new FakeAiProvider(['{"resolution":"done","explanation":"Used the hunk.","needsHuman":false}']);
  const context = await collectProjectContext(root, { ...settings, includeProjectContext: enabled });
  const result = await resolveWithAi(ai, "AGENTS.md", [
    { type: "conflict", local: "local", base: "base", remote: "remote" },
  ], context);

  expect(result.ok).toBe(true);
  if (enabled) {
    expect(ai.requests[0].user).toMatch(/<context-([a-f0-9]+)>\n[\s\S]*module context-information[\s\S]*\n<\/context-\1>/);
  } else {
    expect(context).toBeUndefined();
    expect(ai.requests[0].user).not.toContain("<context-");
    expect(ai.requests[0].user).not.toContain("context-information");
  }
});
