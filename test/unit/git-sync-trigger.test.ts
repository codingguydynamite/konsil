import { expect, it } from "vitest";
import { gitSyncTrigger, type GitHead } from "../../src/ui/git-sync-trigger";

const main: GitHead = { branch: "main", commit: "one" };

it("checks only on a new commit on the same branch", () => {
  expect(gitSyncTrigger(main, { ...main, commit: "two" })).toBe("check");
  expect(gitSyncTrigger(main, { ...main })).toBeUndefined();
  expect(gitSyncTrigger(undefined, main)).toBeUndefined();
});

it("refreshes status for a switch, detached head or initial checkout", () => {
  expect(gitSyncTrigger(main, { branch: "other", commit: "two" })).toBe("refresh");
  expect(gitSyncTrigger(main, { commit: "two" })).toBe("refresh");
  expect(gitSyncTrigger({ branch: "main" }, main)).toBe("check");
});
