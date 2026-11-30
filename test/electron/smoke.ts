import assert from "node:assert/strict";
import * as vscode from "vscode";
import { testConflictFlow } from "./conflict-flow";

const commandNames = [
  "connectRepository",
  "disconnectRepository",
  "createProfile",
  "linkProject",
  "unlinkProject",
  "sync",
  "pull",
  "showStatus",
  "analyzeConsistency",
  "setApiKey",
  "openRepository",
  "refresh",
  "reviewConflict",
  "bringBackIntoSync",
  "conflictEditorAction",
];

export async function run(): Promise<void> {
  const extension = vscode.extensions.getExtension("local.vsc-plugin-ai-konsylium");
  assert.ok(extension, "Private AI Config Manager is installed in the test host");
  await extension.activate();
  assert.ok(extension.isActive, "Private AI Config Manager activates");
  const commands = await vscode.commands.getCommands(true);
  for (const name of commandNames) {
    const id = "privateAiConfig." + name;
    assert.ok(commands.includes(id), id + " is registered");
  }
  await testConflictFlow();
}
