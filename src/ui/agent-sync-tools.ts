import * as vscode from "vscode";
import { z } from "zod";
import { validateDestPath } from "../core/paths";
import { PendingResolutionError } from "../core/pending";
import { UnsavedWorkspaceFile } from "../core/sync-engine";
import { PathError, type Project } from "../core/types";
import { AgentDecisionError, agentChoices, conflictDetails, prepareDecisions, syncPlanId } from "./agent-sync-plan";
import { languageModelToolHost } from "./language-model-api";
import { choiceLabel } from "./review-model";
import { services, type Services } from "./services";
import { updateIgnore } from "./sync-command";
import { SyncProgress } from "./sync-progress";

const shareSetting = "chat.shareConflictContent";
const autoApplySetting = "chat.autoApplySync";
const rememberApproval = "Always apply full Chat syncs";
const autoApplyPermission = "This gives VS Code Chat ongoing permission to write and push full syncs for linked profiles, including agent-merged text. You can revoke it in User Settings.";
const workspace = z.object({ workspace: z.string().min(1).optional() });
const planId = z.string().regex(/^[a-f0-9]{64}$/);
const readInput = workspace.extend({
  planId, dest: z.string().min(1), hunk: z.number().int().min(1),
  offset: z.number().int().min(0).optional(),
});
const applyInput = workspace.extend({
  planId,
  allowPartial: z.boolean().optional(),
  decisions: z.array(z.object({
    dest: z.string().min(1),
    choice: z.enum(["mine", "theirs", "merged", "skip"]),
    target: z.enum(["origin", "override"]).optional(),
    resolutions: z.array(z.string().max(1024 * 1024)).optional(),
  })).max(2_000),
});

type ToolReply = { status: string };
type RunExclusive = <T>(work: () => Promise<T>) => Promise<T | undefined>;
type Target = {
  root: string;
  project: Project;
  scope: string;
  services: Services;
};

async function target(ctx: vscode.ExtensionContext, requested?: string): Promise<Target | ToolReply> {
  if (!vscode.workspace.isTrusted) return { status: "untrusted-workspace" };
  const folders = vscode.workspace.workspaceFolders ?? [];
  if (!folders.length) return { status: "no-workspace" };
  const folder = requested === undefined
    ? (folders.length === 1 ? folders[0] : undefined)
    : folders.find(({ uri }) => uri.fsPath === requested || uri.toString() === requested);
  if (!folder) {
    const reply = { status: "workspace-required", folders: folders.map(({ uri }) => uri.fsPath) };
    return reply;
  }
  const s = services(ctx);
  const project = (await s.state.listProjects({ readOnly: true })).find(({ workspaceUri }) => workspaceUri === folder.uri.toString());
  if (!project) {
    const reply = { status: "blocked", reason: "not-linked" };
    return reply;
  }
  const { remote, branch, patterns, excludes, ignoreTarget } = s.settings;
  return {
    root: folder.uri.fsPath, project, services: s,
    scope: JSON.stringify([project.id, project.profileId, remote, branch, patterns, excludes, ignoreTarget]),
  };
}

async function inspect({ services, root, project }: Target) {
  return services.engine(root, { review: async () => undefined }).inspect(project);
}

async function plan(target: Target, _input: z.infer<typeof workspace>, token: vscode.CancellationToken) {
  const result = await inspect(target);
  if (token.isCancellationRequested) return { status: "cancelled" };
  if (result.status !== "ready") return result;
  const { plan, conflicts, skipped } = result;
  const byPath = new Map(conflicts.map((conflict) => [conflict.dest, conflict]));
  return {
    status: plan.items.some(({ action }) => action !== "NONE") ? "ready" : "up-to-date",
    workspace: target.root, profile: target.project.profileId, branch: target.services.settings.branch,
    planId: syncPlanId(target.scope, plan), massDeletion: plan.massDeletion, skipped,
    changes: plan.items.filter(({ action }) => action !== "NONE").map((item) => ({
      dest: item.dest, action: item.action, conflictKind: item.conflictKind, warnings: item.warnings,
      choices: agentChoices(item, byPath.get(item.dest)),
      inheritedFrom: item.origin !== target.project.profileId && item.remote !== undefined ? item.origin : undefined,
      workspaceExists: item.local !== undefined, colleagueVersionExists: item.remote !== undefined,
    })),
  };
}

async function authorizeChatContent(token: vscode.CancellationToken): Promise<boolean> {
  const config = vscode.workspace.getConfiguration("privateAiConfig");
  if (token.isCancellationRequested) return false;
  if (config.get<boolean>(shareSetting)) return true;
  const approveBoth = "Allow and always apply full syncs";
  const choices = config.get<boolean>(autoApplySetting) ? ["Allow"] : ["Allow", approveBoth];
  const detail = "The model provider may receive your edits, colleagues' edits, and the last synced version. Permission applies across VS Code Chat models until you turn it off in Private AI settings.";
  const choice = await vscode.window.showWarningMessage(
    "Share Private AI conflict text with the model selected in VS Code Chat?",
    { modal: true, detail: choices.includes(approveBoth) ? `${detail}\n\n${approveBoth}: ${autoApplyPermission}` : detail },
    ...choices,
  );
  if (!choice || !choices.includes(choice) || token.isCancellationRequested) return false;
  await config.update(shareSetting, true, vscode.ConfigurationTarget.Global);
  if (choice === approveBoth && !token.isCancellationRequested) {
    await config.update(autoApplySetting, true, vscode.ConfigurationTarget.Global);
  }
  return !token.isCancellationRequested;
}

async function read(target: Target, input: z.infer<typeof readInput>, token: vscode.CancellationToken) {
  validateDestPath(input.dest);
  const result = await inspect(target);
  if (token.isCancellationRequested) return { status: "cancelled" };
  if (result.status !== "ready") return result;
  if (syncPlanId(target.scope, result.plan) !== input.planId) return { status: "stale-plan" };
  const conflict = result.conflicts.find(({ dest }) => dest === input.dest);
  if (!conflict) return { status: "not-a-conflict" };
  const details = conflictDetails(conflict, input.hunk, input.offset ?? 0);
  if (details.status !== "conflict") return details;
  const allowed = await authorizeChatContent(token);
  if (token.isCancellationRequested) return { status: "cancelled" };
  return allowed ? details : { status: "content-access-denied" };
}

async function apply(target: Target, input: z.infer<typeof applyInput>, token: vscode.CancellationToken, refresh: () => void) {
  const { services, root, project, scope } = target;
  let approved = false;
  let needsNewPlan = false;
  let confirmedChanges = false;
  let blockedConflicts: string[] | undefined;
  try {
    const result = await services.engine(root, {
      async review(plan, conflicts) {
        if (token.isCancellationRequested) return;
        if (syncPlanId(scope, plan) !== input.planId) {
          needsNewPlan = true;
          return;
        }
        const proposed = new Map(input.decisions.map(({ dest, choice }) => [dest, choice]));
        const changes = plan.items.filter(({ action }) => action !== "NONE");
        const pendingConflicts = changes.filter(({ action, dest }) => {
          const choice = proposed.get(dest);
          return action === "CONFLICT" && (choice === undefined || choice === "skip");
        }).map(({ dest }) => dest);
        const partial = pendingConflicts.length > 0;
        if (partial && !input.allowPartial) {
          blockedConflicts = pendingConflicts;
          return;
        }

        const decisions = prepareDecisions(plan, conflicts, project.profileId, input.decisions);
        const changeCount = changes.filter(({ dest }) => proposed.get(dest) !== "skip").length;
        if (partial && changeCount === 0) {
          blockedConflicts = pendingConflicts;
          return;
        }
        const canAutoApply = !plan.massDeletion && changeCount === changes.length
          && !changes.some((item) => item.warnings.length || item.action.startsWith("DELETE_")
            || (item.action === "CONFLICT" && proposed.get(item.dest) !== "merged"))
          && !decisions.some((decision) => decision.target === "origin");
        const config = canAutoApply ? vscode.workspace.getConfiguration("privateAiConfig") : undefined;
        if (changeCount > 0 && !approved && !config?.get<boolean>(autoApplySetting)) {
          const byPath = new Map(decisions.map((decision) => [decision.dest, decision]));
          const details = changes.flatMap((item) => {
            const decision = byPath.get(item.dest);
            if (!decision) return [];
            const label = decision.mergedContent ? "Use the agent’s merge" : choiceLabel(item, decision.choice);
            const profile = decision.target === "origin" ? item.origin
              : decision.target === "override" ? project.profileId : undefined;
            return [item.dest + " — " + label + (profile ? " (" + profile + ")" : "")];
          });
          const button = partial ? "Sync remaining changes" : "Apply and sync";
          const question = partial ? "Leave these conflicts pending and sync the remaining Private AI changes?"
            : "Apply the sync plan and push Private AI changes?";
          const count = `${changeCount} changed ${changeCount === 1 ? "file" : "files"}`;
          const permission = config
            ? `\n\n${rememberApproval}: ${autoApplyPermission}`
            : "";
          const consent = await vscode.window.showWarningMessage(question,
            { modal: true, detail: `Profile ${project.profileId}, branch ${services.settings.branch}. ${count}.\n${details.join("\n")}${permission}` },
            ...(config ? [button, rememberApproval] : [button]));
          if (token.isCancellationRequested) return;
          if (consent === rememberApproval && config) {
            await config.update(autoApplySetting, true, vscode.ConfigurationTarget.Global);
          } else if (consent !== button) return;
          if (token.isCancellationRequested) return;
          approved = true;
        }
        confirmedChanges ||= changeCount > 0;
        return decisions;
      },
    }).sync(project, "sync", { reviewEveryRound: true });

    if (needsNewPlan) return { status: "stale-plan", workspaceMayHaveChanged: confirmedChanges, skipped: result.status === "cancelled" ? result.skipped : [] };
    if (blockedConflicts) {
      return { status: "conflicts-pending", conflicts: blockedConflicts };
    }
    if (result.status === "blocked" || result.status === "cancelled") return result;
    try {
      if (!token.isCancellationRequested) await updateIgnore(services, root, project, new SyncProgress("Syncing private configuration"));
    } catch {
      return { ...result, ignoreUpdateFailed: true };
    }
    return result;
  } finally {
    if (confirmedChanges) refresh();
  }
}

export function installAgentSyncTools(ctx: vscode.ExtensionContext, runExclusive: RunExclusive, refresh: () => void) {
  const { lm, LanguageModelToolResult, LanguageModelTextPart } = languageModelToolHost();
  const registerTool = lm?.registerTool?.bind(lm);
  if (!registerTool || !LanguageModelToolResult || !LanguageModelTextPart) return;

  const register = <T extends { workspace?: string }>(
    name: string, message: string, schema: z.ZodType<T>,
    run: (target: Target, input: T, token: vscode.CancellationToken) => Promise<ToolReply>,
  ) => {
    ctx.subscriptions.push(registerTool(name, {
      prepareInvocation: () => ({ invocationMessage: message }),
      async invoke({ input }, token) {
        let reply: ToolReply;
        try {
          const parsed = schema.safeParse(input);
          if (!parsed.success) {
            reply = { status: "invalid-input" };
          } else {
            reply = await runExclusive(async () => {
              if (token.isCancellationRequested) return { status: "cancelled" };
              const selected = await target(ctx, parsed.data.workspace);
              return "status" in selected ? selected : run(selected, parsed.data, token);
            }) ?? { status: "busy" };
          }
        } catch (error) {
          if (error instanceof UnsavedWorkspaceFile) {
            const unsaved = { status: "unsaved-file", dest: error.dest };
            reply = unsaved;
          } else if (error instanceof AgentDecisionError || error instanceof PendingResolutionError) {
            const invalid = { status: "invalid-decision", message: error.message };
            reply = invalid;
          } else {
            reply = { status: error instanceof PathError ? "invalid-path" : "sync-error" };
          }
        }
        return new LanguageModelToolResult([new LanguageModelTextPart(JSON.stringify(reply))]);
      },
    }));
  };

  register("privateAiConfig_planSync", "Checking the private configuration sync plan", workspace, plan);
  register("privateAiConfig_readConflict", "Reading a private configuration conflict", readInput, read);
  register("privateAiConfig_applySync", "Applying resolutions and syncing private configuration", applyInput,
    (target, input, token) => apply(target, input, token, refresh));
}
