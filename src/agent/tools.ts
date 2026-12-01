import { z } from "zod";
import type { SyncPlan, ConflictData, Decision } from "../core/types";
import { agentChoices, syncPlanId } from "../ui/agent-sync-plan";

export const workspace = z.object({ workspace: z.string().min(1).optional() });
const planId = z.string().regex(/^[a-f0-9]{64}$/);
export const readInput = workspace.extend({
  planId,
  dest: z.string().min(1),
  hunk: z.number().int().min(1),
  offset: z.number().int().min(0).optional(),
});
export const applyInput = workspace.extend({
  planId,
  allowPartial: z.boolean().optional(),
  decisions: z
    .array(
      z.object({
        dest: z.string().min(1),
        choice: z.enum(["mine", "theirs", "merged", "skip"]),
        target: z.enum(["origin", "override"]).optional(),
        resolutions: z.array(z.string().max(1024 * 1024)).optional(),
      }),
    )
    .max(2_000),
});

export function describePlan(
  scope: string,
  root: string,
  profile: string,
  branch: string,
  plan: SyncPlan,
  conflicts: ConflictData[],
  skipped: string[],
) {
  const byPath = new Map(conflicts.map((conflict) => [conflict.dest, conflict]));
  return {
    status: plan.items.some(({ action }) => action !== "NONE") ? "ready" : "up-to-date",
    workspace: root,
    profile,
    branch,
    planId: syncPlanId(scope, plan),
    massDeletion: plan.massDeletion,
    skipped,
    changes: plan.items
      .filter(({ action }) => action !== "NONE")
      .map((item) => ({
        dest: item.dest,
        action: item.action,
        conflictKind: item.conflictKind,
        warnings: item.warnings,
        choices: agentChoices(item, byPath.get(item.dest)),
        inheritedFrom: item.origin !== profile && item.remote !== undefined ? item.origin : undefined,
        workspaceExists: item.local !== undefined,
        colleagueVersionExists: item.remote !== undefined,
      })),
  };
}

export function needsApproval(plan: SyncPlan, decisions: Decision[]): boolean {
  const choices = new Map(decisions.map((d) => [d.dest, d.choice]));
  return (
    plan.massDeletion ||
    decisions.some((d) => d.target === "origin" || d.choice === "skip") ||
    plan.items.some(
      (i) =>
        i.action !== "NONE" &&
        (i.warnings.length > 0 ||
          i.action.startsWith("DELETE_") ||
          (i.action === "CONFLICT" && choices.get(i.dest) !== "merged")),
    )
  );
}
