export interface GitHead { branch?: string; commit?: string }

export function gitSyncTrigger(before: GitHead | undefined, after: GitHead): "refresh" | "check" | undefined {
  if (!before) return;
  if (before.branch !== after.branch) return "refresh";
  if (before.commit === after.commit) return;
  return after.branch && after.commit ? "check" : "refresh";
}
