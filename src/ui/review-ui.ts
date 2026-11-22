import { randomUUID } from "node:crypto";
import * as vscode from "vscode";
import { readIfExists } from "../core/fsx";
import { contentHash, isBinary } from "../core/hash";
import { resolveInside } from "../core/paths";
import { clearPending } from "../core/pending";
import type { Choice, ConflictData, Decision, PlanItem, Project, SyncPlan, SyncUi } from "../core/types";
import { askAiForConflict, conflictMarkerText, editConflict } from "./conflict-ui";
import { allowedChoices, choiceLabel, rows, type ReviewRow } from "./review-model";
import type { Services } from "./services";
import { showDiff } from "./virtual-docs";

type DraftDirectory = (newDraft?: boolean) => Promise<string>;

function printable(bytes?: Uint8Array): string {
  if (!bytes) return "";
  return isBinary(bytes) ? "[Binary file]" : Buffer.from(bytes).toString("utf8");
}

async function pickPlanRow(
  items: ReviewRow[],
  statusOnly: boolean,
): Promise<PlanItem | "apply" | undefined> {
  const pick = vscode.window.createQuickPick<ReviewRow>();
  const apply = { iconPath: new vscode.ThemeIcon("check"), tooltip: "Apply" };
  const cancel = { iconPath: new vscode.ThemeIcon("close"), tooltip: statusOnly ? "Close" : "Cancel" };
  pick.title = statusOnly ? "Private AI Config status" : "Review sync changes";
  pick.placeholder = "Select a file to compare versions";
  pick.items = items;
  pick.buttons = statusOnly ? [cancel] : [apply, cancel];

  try {
    return await new Promise((resolve) => {
      pick.onDidHide(() => resolve(undefined));
      pick.onDidTriggerButton((button) => resolve(button === apply ? "apply" : undefined));
      pick.onDidAccept(() => {
        const file = pick.selectedItems[0]?.item;
        if (file) resolve(file);
      });
      pick.show();
    });
  } finally {
    pick.dispose();
  }
}

export class ReviewUi implements SyncUi {
  private readonly aiDecisions = new WeakSet<Decision>();
  private appliedAiResolution = false;

  constructor(
    private readonly services: Services,
    private readonly root: string,
    private readonly project: Project,
  ) {}

  get acceptedAi(): boolean {
    return this.appliedAiResolution;
  }

  private async diff(item: PlanItem, conflict?: ConflictData): Promise<boolean> {
    const repoPath = "profiles/" + item.origin + "/files/" + item.dest;
    const local = conflict
      ? conflict.local
      : item.local ? await readIfExists(await resolveInside(this.root, item.dest)) : undefined;
    const remote = conflict
      ? conflict.remote
      : item.remote ? await readIfExists(await resolveInside(this.services.repo.repoDir, repoPath)) : undefined;
    if ((local && contentHash(local)) !== item.local || (remote && contentHash(remote)) !== item.remote) {
      void vscode.window.showWarningMessage("A reviewed file changed. Run the command again to see the current plan.");
      return false;
    }
    await showDiff(item.dest, printable(local), printable(remote), "Workspace ↔ Profile: " + item.dest);
    return true;
  }

  private async choose(
    item: PlanItem,
    conflict: ConflictData | undefined,
    getPendingDir: DraftDirectory,
  ): Promise<Decision | undefined> {
    const options: { label: string; choice: Choice | "ask-ai" }[] =
      allowedChoices(item).map((choice) => ({ label: choiceLabel(item, choice), choice }));
    const aiConflict = conflict?.segments?.some((segment) => segment.type === "conflict") &&
      this.services.settings.ai.enabled ? conflict : undefined;
    if (aiConflict) options.unshift({ label: "Ask AI", choice: "ask-ai" });

    while (true) {
      const pick = await vscode.window.showQuickPick(options, {
        title: item.dest,
        placeHolder: item.warnings.join(", ") || item.action,
      });
      if (!pick) return;
      if (pick.choice === "ask-ai") {
        if (!aiConflict) continue;
        const resolved = await askAiForConflict(this.services, this.root, aiConflict, () => getPendingDir(true));
        if (resolved === undefined) continue;
        const decision: Decision = { dest: item.dest, choice: "merged", mergedContent: resolved };
        this.aiDecisions.add(decision);
        return this.chooseTarget(item, decision);
      }

      const decision: Decision = { dest: item.dest, choice: pick.choice };
      if (pick.choice === "merged" && item.action === "CONFLICT") {
        const markers = conflict && conflictMarkerText(conflict);
        if (markers === undefined) {
          void vscode.window.showInformationMessage("Choose a version or skip this conflict to continue.");
          return;
        }
        const resolved = await editConflict(await getPendingDir(), item.dest, markers);
        if (resolved === undefined) return;
        decision.mergedContent = resolved;
      }
      return this.chooseTarget(item, decision);
    }
  }

  private async chooseTarget(item: PlanItem, decision: Decision): Promise<Decision | undefined> {
    if (item.origin !== this.project.profileId && (decision.choice === "mine" || decision.choice === "merged")) {
      const options: { label: string; target: NonNullable<Decision["target"]> }[] = [
        { label: "Change shared profile " + item.origin, target: "origin" },
      ];
      if (item.local || decision.choice === "merged") {
        options.unshift({ label: "Override in " + this.project.profileId, target: "override" });
      }
      const target = await vscode.window.showQuickPick(options, {
        placeHolder: "Where should this edit be published?",
      });
      if (!target) return;
      decision.target = target.target;
    }
    return decision;
  }

  async review(plan: SyncPlan, conflicts: ConflictData[], statusOnly = false): Promise<Decision[] | undefined> {
    const projectPending = "pending/" + this.project.id + "/";
    const manualPath = projectPending + randomUUID();
    const usedPaths = new Set<string>();
    const getPendingDir: DraftDirectory = async (newDraft = false) => {
      const pendingPath = newDraft ? projectPending + randomUUID() : manualPath;
      const dir = await resolveInside(this.services.storage, pendingPath);
      usedPaths.add(pendingPath);
      return dir;
    };
    try {
      return await this.reviewPlan(plan, conflicts, statusOnly, getPendingDir);
    } finally {
      await Promise.all([...usedPaths].map(async (pendingPath) => {
        await clearPending(await resolveInside(this.services.storage, pendingPath));
      }));
    }
  }

  private async reviewPlan(
    plan: SyncPlan,
    conflicts: ConflictData[],
    statusOnly: boolean,
    getPendingDir: DraftDirectory,
  ): Promise<Decision[] | undefined> {
    const decisions = new Map<string, Decision>();
    const conflictsByPath = new Map(conflicts.map((conflict) => [conflict.dest, conflict]));
    const reviewRows = rows(plan);
    while (true) {
      const items = reviewRows.map((row) => {
        const decision = row.item && decisions.get(row.item.dest);
        if (!row.item || !decision) return row;
        const selected = this.aiDecisions.has(decision) ? "Use AI resolution" : choiceLabel(row.item, decision.choice);
        const description = [row.description, selected].filter(Boolean).join(" · ");
        return { ...row, description };
      });
      const pick = await pickPlanRow(items, statusOnly);
      if (!pick) return;
      if (pick === "apply") {
        for (const item of plan.items) {
          if (!item.needsDecision || decisions.has(item.dest)) continue;
          const decision = await this.choose(item, conflictsByPath.get(item.dest), getPendingDir);
          if (!decision) break;
          decisions.set(item.dest, decision);
        }
        if (plan.items.every((item) => !item.needsDecision || decisions.has(item.dest))) {
          const applied = [...decisions.values()];
          this.appliedAiResolution ||= applied.some((decision) => this.aiDecisions.has(decision));
          return applied;
        }
        continue;
      }
      const conflict = conflictsByPath.get(pick.dest);
      if (!await this.diff(pick, conflict)) return;
      if (!statusOnly && pick.needsDecision) {
        const decision = await this.choose(pick, conflict, getPendingDir);
        if (decision) decisions.set(decision.dest, decision);
      }
    }
  }
}
