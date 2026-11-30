import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { applyIgnore } from "../../src/core/ignore";
import { runGit } from "../../src/git/git";
import { tempDir } from "../helpers/temp";

it("asks only before changing the .gitignore block and backs up the original", async () => {
  const root = await tempDir();
  const backup = await tempDir();
  expect((await runGit(["init"], { cwd: root })).code).toBe(0);
  const file = join(root, ".gitignore");
  const original = "/existing/\n";
  await writeFile(file, original);
  const confirm = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  const update = () => applyIgnore(root, "gitignore", ["/AGENTS.md"], backup, confirm);

  await update();
  expect(await readFile(file, "utf8")).toBe(original);
  expect(await readdir(backup)).toEqual([]);
  await update();
  expect(await readFile(file, "utf8")).toContain("/AGENTS.md");
  const [saved] = await readdir(backup);
  expect(await readFile(join(backup, saved), "utf8")).toBe(original);
  await update();
  expect(confirm).toHaveBeenCalledTimes(2);
});
