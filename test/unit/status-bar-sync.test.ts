import { expect, it, vi } from "vitest";
import type { ExtensionContext } from "vscode";
import { activate } from "../../src/extension";

const mocks = vi.hoisted(() => {
  const uri = (name: string) => ({ fsPath: `/workspace/${name}`, toString: () => `file:///workspace/${name}` });
  const active = { uri: uri("team") };
  return {
    active,
    folders: [{ uri: uri("other") }, active],
    status: { text: "", command: undefined as { command: string; arguments: string[] } | undefined, show: vi.fn(), hide: vi.fn() },
    commands: new Map<string, (...args: unknown[]) => Promise<unknown>>(),
    sync: vi.fn(),
    pickFolder: vi.fn(),
    error: vi.fn(),
  };
});

vi.mock("vscode", () => ({
  ProgressLocation: { Window: 10 },
  StatusBarAlignment: { Left: 1 },
  EventEmitter: class { event() {} fire() {} dispose() {} },
  window: {
    createOutputChannel: () => ({ appendLine() {} }),
    withProgress: (_options: unknown, task: () => Promise<unknown>) => task(),
    createStatusBarItem: () => mocks.status,
    registerTreeDataProvider: () => ({}),
    onDidChangeActiveTextEditor: () => ({}),
    activeTextEditor: { document: { uri: mocks.active.uri } },
    showWorkspaceFolderPick: mocks.pickFolder,
    showErrorMessage: mocks.error,
  },
  workspace: {
    workspaceFolders: mocks.folders,
    getWorkspaceFolder: () => mocks.active,
    onDidChangeWorkspaceFolders: () => ({}),
    onDidChangeConfiguration: () => ({}),
    onDidSaveTextDocument: () => ({}),
    onDidCreateFiles: () => ({}),
    onDidDeleteFiles: () => ({}),
    onDidRenameFiles: () => ({}),
  },
  commands: {
    registerCommand: (name: string, callback: (...args: unknown[]) => Promise<unknown>) => mocks.commands.set(name, callback),
  },
}));

vi.mock("../../src/ui/virtual-docs", () => ({ installDocuments() {} }));
vi.mock("../../src/ui/conflict-editor", () => ({ installConflictEditor() {} }));
vi.mock("../../src/ui/git-sync", () => ({ installGitSync() {} }));
vi.mock("../../src/ui/sync-command", () => ({
  syncCommand: mocks.sync,
  preview: async () => ({
    skipped: new Set(),
    tracked: new Set(),
    plan: { massDeletion: false, items: [{ dest: "AGENTS.md", action: "NONE" }] },
    baseline: { baseCommit: null },
  }),
}));
vi.mock("../../src/ui/services", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../src/ui/services")>(),
  services: () => ({
    settings: { branch: "main", remote: "/private" },
    repo: { isConnectedTo: async () => true, checkedOutBranch: async () => "main" },
    state: {
      listProjects: async () => [{ id: "team", profileId: "team", workspaceUri: mocks.active.uri.toString() }],
      projectIdFor: () => "team",
    },
  }),
}));

it("starts two-way Sync for the displayed workspace when the status bar shows zero changes", async () => {
  activate({ subscriptions: [] } as unknown as ExtensionContext);
  await vi.waitFor(() => expect(mocks.status.text).toContain("0 pending changes"));
  const button = mocks.status.command;
  expect(button).toMatchObject({ command: "privateAiConfig.sync", arguments: [mocks.active.uri.toString()] });
  await mocks.commands.get(button!.command)!(...button!.arguments);
  expect(mocks.sync).toHaveBeenCalledWith("sync", expect.anything(), mocks.active.uri.toString());
  expect(mocks.pickFolder).not.toHaveBeenCalled();
  expect(mocks.error).not.toHaveBeenCalled();
});
