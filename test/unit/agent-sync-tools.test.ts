import type { CancellationToken, ExtensionContext } from "vscode";
import { expect, it, vi } from "vitest";
import type { ConflictData, SyncPlan, SyncUi } from "../../src/core/types";
import { installAgentSyncTools } from "../../src/ui/agent-sync-tools";

type TextPart = { value: string };
type Tool = {
  invoke(options: { input: object }, token: CancellationToken): Promise<{ content: TextPart[] }>;
};
const mocks = vi.hoisted(() => ({
  register: vi.fn(), confirm: vi.fn(), settings: vi.fn(), services: vi.fn(), updateIgnore: vi.fn(),
}));
const workspaceUri = "file:///workspace";
vi.mock("vscode", () => ({
  LanguageModelTextPart: class { constructor(readonly value: string) {} },
  LanguageModelToolResult: class { constructor(readonly content: TextPart[]) {} },
  ConfigurationTarget: { Global: 1 },
  lm: { registerTool: mocks.register },
  window: { showWarningMessage: mocks.confirm },
  workspace: {
    isTrusted: true, workspaceFolders: [{ uri: { fsPath: "/workspace", toString: () => workspaceUri } }],
    getConfiguration: mocks.settings,
  },
}));
vi.mock("../../src/ui/services", () => ({ services: mocks.services }));
vi.mock("../../src/ui/sync-command", () => ({ updateIgnore: mocks.updateIgnore }));

function setup(incomingFile = false) {
  vi.resetAllMocks();
  const dest = "AGENTS.md";
  const conflict: ConflictData = {
    dest, kind: "content", local: Buffer.from("local\n"), remote: Buffer.from("remote\n"),
    segments: [{ type: "conflict", local: "local\n", base: "base\n", remote: "remote\n" }],
  };
  const plan: SyncPlan = { massDeletion: false, items: [{
    dest, origin: "main", action: "CONFLICT", conflictKind: "content", needsDecision: true, warnings: [],
  }] };
  if (incomingFile) {
    plan.items.push({
      dest: "WORKFLOW.md", origin: "main", action: "ADD_TO_WORKSPACE", needsDecision: false, warnings: [],
    });
  }
  const values = new Map<string, boolean>();
  const update = vi.fn((name: string, value: boolean) => { values.set(name, value); });
  const write = vi.fn();
  mocks.settings.mockReturnValue({ get: (name: string) => values.get(name), update });
  mocks.services.mockReturnValue({
    settings: { branch: "main", ignoreTarget: "none" },
    state: { listProjects: async () => [{ id: "p", workspaceUri, profileId: "main" }] },
    engine: (_root: string, ui: SyncUi) => ({
      inspect: async () => ({ status: "ready", plan, conflicts: [conflict], skipped: [] }),
      sync: async () => {
        const decisions = await ui.review(plan, [conflict]);
        if (!decisions) return { status: "cancelled", skipped: [] };
        write(decisions);
        return { status: "synced", skipped: [] };
      },
    }),
  });
  installAgentSyncTools({ subscriptions: [] } as unknown as ExtensionContext, (work) => work(), vi.fn());
  const invoke = async (name: string, input: object, token = { isCancellationRequested: false }) => {
    const tool = mocks.register.mock.calls.find(([id]) => id === `privateAiConfig_${name}`)?.[1] as Tool;
    const result = await tool.invoke({ input }, token as CancellationToken);
    return JSON.parse(result.content[0].value) as { status: string; planId?: string };
  };
  return { dest, invoke, update, write };
}

it("gates conflict text and writing on separate decisions", async () => {
  const { dest, invoke, update, write } = setup();
  const { planId } = await invoke("planSync", {});
  const read = { planId, dest, hunk: 1 };
  expect(await invoke("readConflict", read)).toEqual({ status: "content-access-denied" });
  mocks.confirm.mockResolvedValueOnce("Allow");
  expect(await invoke("readConflict", read)).toMatchObject({ status: "conflict", local: "local\n", remote: "remote\n" });
  expect(update).toHaveBeenCalledWith("chat.shareConflictContent", true, 1);

  const apply = { planId, decisions: [{ dest, choice: "mine" }] };
  expect(await invoke("applySync", apply)).toMatchObject({ status: "cancelled" });
  expect(write).not.toHaveBeenCalled();
  mocks.confirm.mockResolvedValueOnce("Apply and sync");
  expect(await invoke("applySync", apply)).toMatchObject({ status: "synced" });
  expect(write).toHaveBeenCalledExactlyOnceWith([{ dest, choice: "mine" }]);
});

it("reports cancellation when a conflict read is interrupted during consent", async () => {
  const { dest, invoke, update } = setup();
  const { planId } = await invoke("planSync", {});
  const token = { isCancellationRequested: false };
  mocks.confirm.mockImplementationOnce(async () => {
    token.isCancellationRequested = true;
    return "Allow";
  });
  expect(await invoke("readConflict", { planId, dest, hunk: 1 }, token)).toEqual({ status: "cancelled" });
  expect(update).not.toHaveBeenCalled();
});

it("keeps skipped or omitted conflicts pending before applying other files", async () => {
  const { dest, invoke, write } = setup(true);
  const { planId } = await invoke("planSync", {});
  for (const decisions of [[], [{ dest, choice: "skip" }]]) {
    expect(await invoke("applySync", { planId, decisions })).toMatchObject({
      status: "conflicts-pending", conflicts: [dest],
    });
  }
  expect(mocks.confirm).not.toHaveBeenCalled();
  expect(mocks.updateIgnore).not.toHaveBeenCalled();
  expect(write).not.toHaveBeenCalled();
});

it("requires explicit skips and a separate confirmation to sync remaining files", async () => {
  const { dest, invoke, write } = setup(true);
  const { planId } = await invoke("planSync", {});
  const apply = { planId, allowPartial: true, decisions: [{ dest, choice: "skip" }] };
  expect(await invoke("applySync", { ...apply, decisions: [] })).toMatchObject({ status: "invalid-decision" });
  expect(await invoke("applySync", apply)).toMatchObject({ status: "cancelled" });
  expect(mocks.confirm).toHaveBeenCalledWith(
    expect.any(String),
    { modal: true, detail: expect.stringContaining("1 changed file") },
    "Sync remaining changes",
  );
  expect(write).not.toHaveBeenCalled();

  mocks.confirm.mockResolvedValueOnce("Sync remaining changes");
  expect(await invoke("applySync", apply)).toMatchObject({ status: "synced" });
  expect(write).toHaveBeenCalledExactlyOnceWith([{ dest, choice: "skip" }]);
});

it("keeps the conflict pending when there are no other changes to sync", async () => {
  const { dest, invoke, write } = setup();
  const { planId } = await invoke("planSync", {});
  expect(await invoke("applySync", { planId, allowPartial: true, decisions: [{ dest, choice: "skip" }] }))
    .toMatchObject({ status: "conflicts-pending", conflicts: [dest] });
  expect(mocks.confirm).not.toHaveBeenCalled();
  expect(write).not.toHaveBeenCalled();
});
