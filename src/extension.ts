import * as v from "vscode";
import { services } from "./ui/services";
import { command, showBlocked } from "./ui/commands";
import { Blocked } from "./core/profile-ops";
import { redact } from "./git/git";
import { installDocuments } from "./ui/virtual-docs";
import { installTree } from "./ui/tree";

const treeChangingCommands = new Set([
  "connectRepository", "disconnectRepository", "createProfile", "linkProject", "unlinkProject", "sync", "pull",
]);

export function activate(ctx: v.ExtensionContext) {
  installDocuments(ctx);
  const refreshTree = installTree(ctx);
  const log = v.window.createOutputChannel("Private AI Config");
  ctx.subscriptions.push(log);
  for (const name of [
    "connectRepository", "disconnectRepository", "createProfile", "linkProject", "unlinkProject",
    "sync", "pull", "showStatus", "analyzeConsistency", "setApiKey", "openRepository", "refresh",
  ]) {
    ctx.subscriptions.push(v.commands.registerCommand("privateAiConfig." + name, async () => {
      const s = services(ctx);
      log.appendLine(redact(name));
      try {
        return await v.window.withProgress(
          { location: v.ProgressLocation.Window, title: "Private AI Config" },
          () => name === "refresh" ? refreshTree() : command(name, s),
        );
      } catch (error) {
        if (error instanceof Blocked) await showBlocked(s, error.reason);
        else await v.window.showErrorMessage("Private AI Config could not complete " + name + ". Check the repository connection and file permissions.");
      } finally {
        if (treeChangingCommands.has(name)) void refreshTree();
      }
    }));
  }
}
