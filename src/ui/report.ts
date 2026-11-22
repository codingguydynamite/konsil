import * as vscode from "vscode";
import type { ConsistencyResult } from "../ai/consistency";
import { renderConsistencyReport } from "./report-model";
import { document } from "./virtual-docs";

export async function showConsistencyReport(result: ConsistencyResult): Promise<void> {
  const uri = document("AI Config Consistency.md", renderConsistencyReport(result));
  const report = await vscode.workspace.openTextDocument(uri);
  await vscode.window.showTextDocument(report, { preview: true });
}
