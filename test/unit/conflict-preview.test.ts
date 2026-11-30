import { expect, it, vi } from "vitest";
import { contentHash } from "../../src/core/hash";
import type { ConflictData, Project, SyncPlan } from "../../src/core/types";
import { ReviewUi } from "../../src/ui/review-ui";
import type { Services } from "../../src/ui/services";

const mocks = vi.hoisted(() => ({
  diff: vi.fn(), notify: vi.fn(), execute: vi.fn(), openEditor: vi.fn(),
}));
vi.mock("../../src/ui/conflict-editor", () => ({
  hasConflictEditor: () => true,
  openConflictEditor: mocks.openEditor,
}));
vi.mock("../../src/ui/virtual-docs", () => ({ showDiff: mocks.diff }));
vi.mock("vscode", () => ({
  ThemeIcon: class {},
  commands: { executeCommand: mocks.execute },
  window: {
    showInformationMessage: mocks.notify,
    createQuickPick: () => {
      let accept: () => void;
      return {
        items: [],
        get selectedItems() { return this.items; },
        onDidHide() {}, onDidTriggerButton() {}, dispose() {},
        onDidAccept(listener: () => void) { accept = listener; },
        show() { accept(); },
      };
    },
  },
}));

it("shows the two versions in a read-only diff and opens a fresh sync review on request", async () => {
  const workspaceUri = "file:///workspace";
  const project: Project = { id: "p", workspaceUri, profileId: "main", linkedAt: "" };
  const dest = "AGENTS.md";
  const local = Buffer.from("Workspace copy\n");
  const remote = Buffer.from("Incoming copy\n");
  const conflict: ConflictData = { dest, kind: "content", local, remote };
  const plan: SyncPlan = { massDeletion: false, items: [{
    dest, origin: "main", action: "CONFLICT", conflictKind: "content", warnings: [], needsDecision: true,
    local: contentHash(local), remote: contentHash(remote),
  }] };
  mocks.notify.mockResolvedValue("Resolve in Sync");

  await new ReviewUi({ storage: "/storage" } as Services, "/workspace", project).review(plan, [conflict], true);

  expect(mocks.diff).toHaveBeenCalledWith(dest, "Workspace copy\n", "Incoming copy\n",
    "Read-only preview · Workspace ↔ Private profile: " + dest);
  expect(mocks.notify).toHaveBeenCalledWith(expect.stringMatching(/read-only/i), "Resolve in Sync", "Back to Status");
  expect(mocks.execute).toHaveBeenCalledWith("privateAiConfig.reviewConflict", workspaceUri, dest);
  expect(mocks.openEditor).not.toHaveBeenCalled();
});
