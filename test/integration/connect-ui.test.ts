import { join } from "node:path";
import type { ExtensionContext } from "vscode";
import { beforeEach, expect, it, vi } from "vitest";
import { connectRepository } from "../../src/ui/connect-repository";
import { services } from "../../src/ui/services";
import { runGit } from "../../src/git/git";
import { createRemote, rawClone } from "../helpers/remote";
import { tempDir } from "../helpers/temp";

const mocks = vi.hoisted(() => ({
  settings: new Map<string, unknown>(),
  input: vi.fn(),
  pick: vi.fn(),
  warning: vi.fn(),
}));

vi.mock("vscode", () => ({
  window: {
    showInputBox: mocks.input,
    showQuickPick: mocks.pick,
    showWarningMessage: mocks.warning,
    showInformationMessage: vi.fn(),
    withProgress: (_options: unknown, work: () => Promise<unknown>) => work(),
  },
  ProgressLocation: { Window: 10 },
  ConfigurationTarget: { Global: 1 },
  workspace: { getConfiguration: () => ({
    get: (name: string, fallback: unknown) => mocks.settings.get(name) ?? fallback,
    update: async (name: string, value: unknown) => { mocks.settings.set(name, value); },
  }) },
}));

async function testServices() {
  const recorded = new Map<string, unknown>();
  const ctx = {
    globalStorageUri: { fsPath: join(await tempDir(), "storage") },
    globalState: {
      get: (name: string) => recorded.get(name),
      update: async (name: string, value: unknown) => { recorded.set(name, value); },
    },
  } as unknown as ExtensionContext;
  return { ctx, s: services(ctx) };
}

function selectBranch(branch: string): void {
  mocks.pick.mockImplementationOnce(async (items: { branch: string }[]) => items.find((item) => item.branch === branch));
}

beforeEach(() => {
  mocks.settings.clear();
  mocks.input.mockReset();
  mocks.pick.mockReset();
  mocks.warning.mockReset();
});

it("uses the selected branch to connect and persists it as the branch used by later commands", async () => {
  const remote = await createRemote();
  const seed = await rawClone(remote);
  const branch = "settings/team";
  expect((await runGit(["push", "origin", `HEAD:refs/heads/${branch}`], { cwd: seed.dir })).code).toBe(0);
  const { ctx, s } = await testServices();
  mocks.input.mockResolvedValueOnce(remote).mockResolvedValueOnce("Test").mockResolvedValueOnce("test@example.com");
  selectBranch(branch);

  await connectRepository(s);

  const connected = services(ctx);
  expect(connected.settings).toMatchObject({ remote, branch });
  expect(await connected.repo.checkedOutBranch()).toBe(branch);
  expect(await connected.repo.preflight(remote)).toBeUndefined();
  expect(mocks.warning).not.toHaveBeenCalled();
});

it("leaves settings and local storage untouched when branch selection is cancelled", async () => {
  const remote = await createRemote();
  const { s } = await testServices();
  mocks.input.mockResolvedValueOnce(remote);
  mocks.pick.mockResolvedValueOnce(undefined);

  await connectRepository(s);

  expect(mocks.settings.size).toBe(0);
  expect(await s.repo.isCloned()).toBe(false);
});

it("preserves a linked project baseline when reconnecting to a different configuration source", async () => {
  const remote = await createRemote();
  const { ctx, s } = await testServices();
  const workspaceUri = "file:///workspace";
  const id = s.state.projectIdFor(workspaceUri);
  const profileId = "example";
  const baseline = { version: 1 as const, projectId: id, profileId, baseCommit: "a".repeat(40), files: {} };
  await s.state.saveProject({ id, workspaceUri, profileId, linkedAt: new Date().toISOString() });
  await s.state.writeBaseline(baseline);
  await ctx.globalState.update("lastRepositoryConnection", { remote: join(s.storage, "old-origin.git"), branch: "main" });
  mocks.input.mockResolvedValueOnce(remote);
  selectBranch("main");

  await connectRepository(s);

  expect(mocks.warning).toHaveBeenCalledWith(expect.stringContaining("Unlink existing projects"));
  expect(mocks.settings.size).toBe(0);
  expect(await s.repo.isCloned()).toBe(false);
  expect(await s.state.readBaseline(id)).toEqual(baseline);
});
