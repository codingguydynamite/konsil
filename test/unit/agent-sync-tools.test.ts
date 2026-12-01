import type { CancellationToken, ExtensionContext } from "vscode";
import { expect, it, vi } from "vitest";
import type { ConflictData, SyncPlan, SyncUi } from "../../src/core/types";
import { installAgentSyncTools } from "../../src/ui/agent-sync-tools";

type TextPart = { value: string };
type Tool = {
  invoke(options: { input: object }, token: CancellationToken): Promise<{ content: TextPart[] }>;
};
const mocks = vi.hoisted(() => ({
  register: vi.fn(), confirm: vi.fn(), settings: vi.fn(), services: vi.fn(),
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
vi.mock("../../src/ui/sync-command", () => ({ updateIgnore: vi.fn() }));

it("gates conflict text and writing on separate decisions", async () => {
  const dest = "AGENTS.md";
  const conflict: ConflictData = {
    dest, kind: "content", local: Buffer.from("local\n"), remote: Buffer.from("remote\n"),
    segments: [{ type: "conflict", local: "local\n", base: "base\n", remote: "remote\n" }],
  };
  const plan: SyncPlan = { massDeletion: false, items: [{
    dest, origin: "main", action: "CONFLICT", conflictKind: "content", needsDecision: true, warnings: [],
  }] };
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
  const invoke = async (name: string, input: object) => {
    const tool = mocks.register.mock.calls.find(([id]) => id === `privateAiConfig_${name}`)?.[1] as Tool;
    const result = await tool.invoke({ input }, { isCancellationRequested: false } as CancellationToken);
    return JSON.parse(result.content[0].value) as { status: string; planId?: string };
  };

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
