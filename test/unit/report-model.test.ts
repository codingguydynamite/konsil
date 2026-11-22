import { describe, expect, it } from "vitest";
import { renderConsistencyReport } from "../../src/ui/report-model";

describe("consistency report", () => {
  it("reports no findings", () => {
    expect(renderConsistencyReport({ findings: [], skippedFiles: [] })).toContain("No contradictions found.");
  });

  it("includes both quotes, the problem, and the suggestion as Markdown text", () => {
    const report = renderConsistencyReport({
      findings: [{
        fileA: "AGENTS.md",
        quoteA: "Write focused tests.",
        fileB: ".cursor/rules.mdc",
        quoteB: "Avoid writing tests.",
        problem: "Conflicting <rules>",
        suggestion: "Adopt one policy [link](command:unsafe)",
      }],
      skippedFiles: [],
    });
    expect(report).toContain("AGENTS\\.md");
    expect(report).toContain("\n    Write focused tests.");
    expect(report).toContain("\n    Avoid writing tests.");
    expect(report).toContain("Conflicting \\<rules\\>");
    expect(report).toContain("Adopt one policy \\[link\\]\\(command:unsafe\\)");
  });

  it("lists files that did not fit the analysis budget", () => {
    const report = renderConsistencyReport({ findings: [], skippedFiles: ["CLAUDE.md", "rules.md"] });
    expect(report).toContain("## Files over the character budget");
    expect(report).toContain("- CLAUDE\\.md");
    expect(report).toContain("- rules\\.md");
  });
});
