import * as vscode from "vscode";
import { collectProjectContext } from "../ai/context";
import { resolveWithAi } from "../ai/resolve-conflict";
import { isBinary, normalizeEol } from "../core/hash";
import { PendingResolutionError, readResolved, writePending } from "../core/pending";
import type { ConflictData } from "../core/types";
import { getAiProvider } from "./ai-services";
import type { Services } from "./services";
import { document, showDiff } from "./virtual-docs";

function markerSection(bytes?: Uint8Array): string {
  if (!bytes) return "";
  const text = Buffer.from(normalizeEol(bytes)).toString("utf8");
  return text && !text.endsWith("\n") ? text + "\n" : text;
}

export function conflictMarkerText(conflict: ConflictData): string | undefined {
  if ([conflict.local, conflict.base, conflict.remote].some((bytes) => bytes && isBinary(bytes))) {
    return undefined;
  }
  return conflict.markerText ?? [
    "<<<<<<< local\n", markerSection(conflict.local),
    "||||||| base\n", markerSection(conflict.base),
    "=======\n", markerSection(conflict.remote),
    ">>>>>>> remote\n",
  ].join("");
}

export async function editConflict(dir: string, dest: string, markerText: string): Promise<Uint8Array | undefined> {
  const file = await writePending(dir, dest, markerText);
  const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(file));
  await vscode.window.showTextDocument(doc, { preview: false });

  while (await vscode.window.showInformationMessage(
    "Resolve the conflict in the pending editor, then choose Use this file.",
    "Use this file",
    "Cancel",
  ) === "Use this file") {
    try {
      if (doc.isDirty && !await doc.save()) {
        throw new PendingResolutionError("Save the pending file before using it.");
      }
      return await readResolved(dir, dest);
    } catch (error) {
      if (!(error instanceof PendingResolutionError)) throw error;
      if (await vscode.window.showWarningMessage(error.message, "Keep editing") !== "Keep editing") return;
    }
  }
}

export async function askAiForConflict(
  services: Services,
  workspaceRoot: string,
  conflict: ConflictData,
  getDraftDir: () => Promise<string>,
): Promise<Uint8Array | undefined> {
  if (!conflict.segments) return;
  try {
    const provider = await getAiProvider(services);
    if (!provider) return;
    const context = await collectProjectContext(workspaceRoot, services.settings.ai);
    const proposal = await resolveWithAi(provider, conflict.dest, conflict.segments, context);
    if (!proposal.ok) {
      void vscode.window.showWarningMessage(proposal.reason);
      return;
    }

    const local = Buffer.from(conflict.local ?? []).toString("utf8");
    await showDiff(conflict.dest, local, proposal.text, "Local ↔ Proposed — " + conflict.dest);
    const notes = proposal.notes.map(({ index, explanation, needsHuman }) =>
      "## Hunk " + (index + 1) + (needsHuman ? " (review needed)" : "") + "\n\n" + explanation);
    const noteDoc = await vscode.workspace.openTextDocument(
      document("AI proposal.md", ["# AI conflict proposal", ...notes].join("\n\n")),
    );
    await vscode.window.showTextDocument(noteDoc, {
      viewColumn: vscode.ViewColumn.Beside, preserveFocus: true, preview: true,
    });
    const action = await vscode.window.showInformationMessage(
      "Review the AI proposal for " + conflict.dest + ".",
      "Accept", "Edit", "Reject",
    );
    if (action === "Accept") return Buffer.from(proposal.text);
    if (action === "Edit") return await editConflict(await getDraftDir(), conflict.dest, proposal.text);
  } catch {
    void vscode.window.showWarningMessage("Could not prepare the AI proposal. You can choose another resolution.");
  }
}
