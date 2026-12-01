import { resolveCodex, codexLaunchArgs } from "./codex-launch";
import * as v from "vscode";
import { access as canAccess } from "node:fs/promises";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { installMcpRuntime } from "./mcp-runtime";
import { atomicWrite, removeIfExists } from "../core/fsx";
import { withLock } from "../core/profile-ops";
import { accessPath, accessSchema, settingsPath } from "../mcp/access";
import { folder, type Services } from "./services";

async function claudeExecutable(): Promise<string> {
  const extension = v.extensions.getExtension("anthropic.claude-code");
  if (extension) {
    const binary = process.platform === "win32" ? "claude.exe" : "claude";
    const bundled = join(extension.extensionPath, "resources", "native-binary", binary);
    try {
      await canAccess(bundled);
      return bundled;
    } catch { /* The CLI may be installed separately on the workspace host. */ }
  }
  return "claude";
}

export async function configureMcp(s: Services) {
  if (!v.workspace.isTrusted) return;
  const f = await folder();
  if (!f) return;
  const project = (await s.state.listProjects({ readOnly: true })).find(
    (p) => p.workspaceUri === f.uri.toString(),
  );
  if (!project) {
    void v.window.showWarningMessage("Link this workspace to a private profile first.");
    return;
  }
  const path = await accessPath(s.storage, project.id);
  const claude = "Connect Claude Code";
  const launch = "Start Codex with Private AI";
  const codex = "Copy Codex MCP configuration";
  const copy = "Copy settings for another MCP client";
  const action = await v.window.showQuickPick([claude, launch, codex, copy, "Disconnect external agents"], {
    title: "Connect an external agent to " + project.profileId,
    placeHolder:
      "Connecting allows conflict text to reach the agent and its provider, and authorizes full syncs and pushes.",
  });
  if (!action) return;
  if (action === "Disconnect external agents") {
    await withLock(s.storage, () => removeIfExists(path));
    void v.window.showInformationMessage("External sync access revoked for this project.");
    return;
  }
  const cli = action === launch ? await v.window.withProgress({
    location: v.ProgressLocation.Notification, title: "Locating Codex CLI"
  }, () => resolveCodex(v.extensions.getExtension("openai.chatgpt")?.extensionPath)) : undefined;
  if (action === launch && !cli) {
    void v.window.showWarningMessage("Codex CLI was not found on this workspace host. Install the Codex extension or run npm install -g @openai/codex, reload VS Code and try again.");
    return;
  }
  const access = accessSchema.parse({
    root: f.uri.fsPath,
    projectId: project.id,
    linkedAt: project.linkedAt,
    profile: project.profileId,
    settings: s.settings,
  });
  const server = await installMcpRuntime(s.ctx);
  const args = [server, s.storage, project.id];
  if (action === claude) {
    try {
      await promisify(execFile)(
        await claudeExecutable(),
        ["mcp", "add", "--transport", "stdio", "--scope", "local", "private-ai", "--", "node", ...args],
        { cwd: f.uri.fsPath, timeout: 15000, windowsHide: true },
      );
    } catch {
      void v.window.showWarningMessage(
        "Claude registration failed. Check that the Claude CLI is installed and remove an existing local private-ai registration before reconnecting.",
      );
      return;
    }
  } else if (action !== launch) {
    const config =
      action === codex
        ? `[mcp_servers.private-ai]\ncommand = "node"\nargs = ${JSON.stringify(args)}\n`
        : JSON.stringify({ mcpServers: { "private-ai": { command: "node", args } } }, null, 2);
    await v.env.clipboard.writeText(config);
  }
  await withLock(s.storage, async () => {
    await atomicWrite(await settingsPath(s.storage, project.id), JSON.stringify(access.settings));
    await atomicWrite(path, JSON.stringify(access));
  });
  if (cli) {
    const task = new v.Task({type:"private-ai-codex"}, f, "Codex", "Private AI",
      new v.ProcessExecution(cli.binary, [...cli.prefix, ...codexLaunchArgs(args)], {cwd:f.uri.fsPath}));
    task.presentationOptions = {focus:true,panel:v.TaskPanelKind.New};
    await v.tasks.executeTask(task);
    return;
  }
  void v.window.showInformationMessage(
    action === claude
      ? "Claude Code connected. Restart its session to load the sync tools."
      : "Private AI MCP launch settings copied.",
  );
}
