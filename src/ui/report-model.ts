import type { ConsistencyResult } from "../ai/consistency";

function text(value: string): string {
  return value.replace(/\s+/g, " ").trim().replace(/[\\`*_{}\[\]()#+.!|<>~&-]/g, "\\$&");
}

function quote(value: string): string {
  return value.split(/\r\n|\n|\r/).map((line) => "    " + line).join("\n");
}

export function renderConsistencyReport(result: ConsistencyResult): string {
  const sections = ["# AI Config Consistency"];
  if (!result.findings.length) sections.push("No contradictions found.");

  for (const finding of result.findings) {
    sections.push(
      "## " + text(finding.fileA) + " and " + text(finding.fileB),
      text(finding.problem),
      "**" + text(finding.fileA) + "**",
      quote(finding.quoteA),
      "**" + text(finding.fileB) + "**",
      quote(finding.quoteB),
      "**Suggestion** " + text(finding.suggestion),
    );
  }

  if (result.skippedFiles.length) {
    sections.push(
      "## Files over the character budget",
      result.skippedFiles.map((dest) => "- " + text(dest)).join("\n"),
    );
  }
  return sections.join("\n\n") + "\n";
}
