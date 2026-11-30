import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { expect, it } from "vitest";
import { clientFileIgnored, clientGitPath } from "../../src/git/client-file";
import { applyIgnore, computeEntries } from "../../src/core/ignore";
import { createRemote, rawClone } from "../helpers/remote";
import { tempDir } from "../helpers/temp";

it("identifies the Git-root path and verifies a local ignore rule from a nested workspace", async () => {
  const clone = await rawClone(await createRemote());
  const work = join(clone.dir, "packages", "app");
  await mkdir(work, { recursive: true });
  const dest = "AGENTS.md";
  await clone.write("packages/app/" + dest, "local config\n");
  expect(await clientGitPath(work, dest)).toBe("packages/app/AGENTS.md");
  expect(await clientFileIgnored(work, dest)).toBe(false);
  const entries = computeEntries([dest], [dest], new Set(), "packages/app/");
  await applyIgnore(work, "exclude", entries, await tempDir());
  expect(await clientFileIgnored(work, dest)).toBe(true);
  await expect(clientGitPath(work, "../outside")).rejects.toThrow();
});
