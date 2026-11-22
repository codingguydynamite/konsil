import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, it } from "vitest";
import { analyze, selectFiles, type ConsistencyFinding } from "../../src/ai/consistency";
import { FakeAiProvider } from "../helpers/fake-ai";
import { tempDir } from "../helpers/temp";

const files = [
  { dest: "AGENTS.md", text: "Indent with   tabs.\r\nUse the shared formatter." },
  { dest: ".cursor/rules/format.mdc", text: "Indent with spaces." },
];

const contradiction: ConsistencyFinding = {
  fileA: files[0].dest,
  quoteA: "Indent with tabs.",
  fileB: files[1].dest,
  quoteB: "Indent with spaces.",
  problem: "The rules prescribe different indentation.",
  suggestion: "Use the formatter settings as the source of truth.",
};

function provider(findings: ConsistencyFinding[]) {
  return new FakeAiProvider([JSON.stringify({ findings })]);
}

it("returns a contradiction supported by quotes when whitespace differs", async () => {
  const ai = provider([contradiction]);
  expect(await analyze(ai, files)).toEqual({ findings: [contradiction], skippedFiles: [] });
  expect(ai.requests[0].user).toContain(files[0].dest);
  expect(ai.requests[0].user).toContain(files[1].dest);
});

it("drops findings with absent paths, absent quotes, or empty quotes", async () => {
  const ai = provider([
    { ...contradiction, fileA: "missing.md" },
    { ...contradiction, quoteB: "Do not use spaces." },
    { ...contradiction, quoteA: "  " },
    contradiction,
  ]);
  expect((await analyze(ai, files)).findings).toEqual([contradiction]);
});

it("caps verified findings at 20", async () => {
  const findings = Array.from({ length: 25 }, (_, index) => ({ ...contradiction, problem: String(index) }));
  expect((await analyze(provider(findings), files)).findings).toEqual(findings.slice(0, 20));
});

it("selects the largest files that fit and reports files over the budget", async () => {
  const small = { dest: "RULES", text: "12" };
  const large = { dest: "instructions.txt", text: "12345678" };
  const tooLarge = { dest: "oversized.md", text: "12345678901" };
  const noSpace = { dest: "unfitting.mdc", text: "123" };
  const unsupported = { dest: "settings.json", text: "{}" };
  const candidates = [small, large, tooLarge, noSpace, unsupported];
  const selection = { selectedFiles: [large, small], skippedFiles: [tooLarge.dest, noSpace.dest] };
  expect(selectFiles(candidates, 10)).toEqual(selection);

  const ai = provider([]);
  expect(await analyze(ai, candidates, 10)).toEqual({ findings: [], skippedFiles: selection.skippedFiles });
  expect(ai.requests[0].user).toContain(large.dest);
  expect(ai.requests[0].user).not.toContain(tooLarge.dest);
  expect(ai.requests[0].user).not.toContain(unsupported.dest);
});

it("returns a safe error when the provider fails and preserves source bytes", async () => {
  const file = join(await tempDir(), "AGENTS.md");
  await writeFile(file, files[0].text);
  const original = await readFile(file);
  const ai = new FakeAiProvider([new Error("provider echoed private contents")]);

  const result = await analyze(ai, [{ dest: "AGENTS.md", text: original.toString("utf8") }]);

  expect(result).toMatchObject({ findings: [], skippedFiles: [], error: expect.any(String) });
  expect(result.error).not.toContain("private contents");
  expect(await readFile(file)).toEqual(original);
});

it("preserves skipped files without contacting the provider when none fit", async () => {
  const ai = new FakeAiProvider([]);
  expect(await analyze(ai, files, 1)).toEqual({ findings: [], skippedFiles: files.map((file) => file.dest) });
  expect(ai.requests).toHaveLength(0);
});
