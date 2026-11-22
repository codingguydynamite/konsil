import type { Choice, PlanItem, SyncPlan } from "../core/types";

export function allowedChoices(item: PlanItem): Choice[] {
  if (!item.needsDecision) return [];
  if (item.action === "MERGED") return ["merged", "mine", "skip"];
  if (item.action === "CONFLICT" && (item.conflictKind === "content" || item.conflictKind === "add-add")) {
    return ["mine", "theirs", "merged", "skip"];
  }
  if (item.action === "CONFLICT" || item.action.startsWith("DELETE_")) return ["mine", "theirs", "skip"];
  return ["mine", "skip"];
}

export function choiceLabel(item: PlanItem, choice: Choice): string {
  switch (choice) {
    case "skip":
      return "Skip this file";
    case "merged":
      return item.action === "MERGED" ? "Use clean merge" : "Resolve manually";
    case "mine":
      if (item.action === "DELETE_IN_REPO" || item.conflictKind === "delete-modify") return "Publish deletion to repository";
      if (item.action === "DELETE_IN_WORKSPACE" || item.conflictKind === "modify-delete") return "Keep workspace file and re-add it to repository";
      if (item.action.endsWith("_REPO")) return "Publish workspace version";
      return "Keep workspace version";
    case "theirs":
      if (item.action === "DELETE_IN_WORKSPACE" || item.conflictKind === "modify-delete") return "Delete workspace file";
      if (item.action === "DELETE_IN_REPO" || item.conflictKind === "delete-modify") return "Restore workspace file from repository";
      return "Use repository version";
  }
}

export interface ReviewRow {
  label: string;
  description?: string;
  item?: PlanItem;
}

export function rows(plan: SyncPlan): ReviewRow[] {
  const files = plan.items.map((item) => ({
    label: item.action + "  " + item.dest,
    description: item.warnings.join(", "),
    item,
  }));
  return plan.massDeletion
    ? [{ label: "Missing workspace files will be restored to prevent mass deletion." }, ...files]
    : files;
}
