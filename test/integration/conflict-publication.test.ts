import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, it, vi } from "vitest";
import { StateStore } from "../../src/core/state";
import { SyncEngine } from "../../src/core/sync-engine";
import type { Decision, SyncUi } from "../../src/core/types";
import { runGit } from "../../src/git/git";
import { PrivateRepo } from "../../src/git/private-repo";
import type { Services } from "../../src/ui/services";
import { syncCommand } from "../../src/ui/sync-command";
import { tempDir } from "../helpers/temp";

interface Row { label: string }
const mocks = vi.hoisted(() => ({ folder: vi.fn(), draft: vi.fn(), apply: vi.fn(), information: vi.fn() }));
vi.mock("../../src/ui/services", () => ({ folder: mocks.folder }));
vi.mock("../../src/ui/conflict-editor", () => ({ hasConflictEditor: () => true, openConflictEditor: mocks.draft }));
vi.mock("vscode", () => ({
  ThemeIcon: class {},
  window: {
    showInformationMessage: mocks.information,
    createQuickPick: () => {
      let accept: () => void;
      const pick = {
        items: [] as Row[], selectedItems: [] as Row[], ignoreFocusOut: false,
        onDidHide() {}, onDidTriggerButton() {}, dispose() {},
        onDidAccept(listener: () => void) { accept = listener; },
        show() {
          const row = mocks.apply(pick);
          pick.selectedItems = [row];
          accept();
        },
      };
      return pick;
    },
  },
}));

it.each([
  { mode: "sync" as const, apply: "Apply and sync", notification: "Changes synced" },
  { mode: "pull" as const, apply: "Apply to workspace", notification: "Workspace pulled" },
])("accepts a draft and confirms $mode from the review list", async ({ mode, apply, notification }) => {
  vi.clearAllMocks();
  const root = await tempDir();
  const storage = await tempDir();
  const repo = new PrivateRepo(join(storage, "repo"), "main");
  const git = async (...args: string[]) => {
    const result = await runGit(args, { cwd: repo.repoDir });
    expect(result.code).toBe(0);
    return result.stdout;
  };
  const dest = "AGENTS.md";
  const repoPath = "profiles/main/files/" + dest;
  const manifest = "profiles/main/profile.json";
  await mkdir(join(repo.repoDir, "profiles/main/files"), { recursive: true });
  await git("init", "--initial-branch=main");
  await git("config", "user.name", "Test author");
  await git("config", "user.email", "test@example.test");
  await git("config", "core.autocrlf", "false");
  await git("config", "commit.gpgsign", "false");
  await writeFile(join(repo.repoDir, manifest), '{"version":1,"description":"","extends":[]}');
  await writeFile(join(repo.repoDir, repoPath), "base\n");
  await repo.commitPaths([manifest, repoPath], "Seed profile");
  vi.spyOn(repo, "preflight").mockResolvedValue(undefined);
  vi.spyOn(repo, "fetchAndFastForward").mockImplementation(async () => (await git("rev-parse", "HEAD")).trim());
  const push = vi.spyOn(repo, "push").mockResolvedValue("ok");
  const state = new StateStore(storage);
  const workspaceUri = pathToFileURL(root).href;
  const project = { id: state.projectIdFor(workspaceUri), workspaceUri, profileId: "main", linkedAt: "" };
  await state.saveProject(project);
  const settings = { storage, remote: "", patterns: [dest], excludes: [] };
  const engine = (workspaceRoot: string, ui: SyncUi) => new SyncEngine(state, repo,
    { ...settings, workspaceRoot }, ui, () => false);
  await engine(root, { review: async () => [] }).sync(project, "pull");
  await writeFile(join(root, dest), "workspace\n");
  await writeFile(join(repo.repoDir, repoPath), "remote\n");
  await repo.commitPaths([repoPath], "Update profile");

  const resolution: Decision = { dest, choice: "merged", mergedContent: Buffer.from("resolved\n") };
  mocks.folder.mockResolvedValue({ uri: { fsPath: root, toString: () => workspaceUri } });
  mocks.draft.mockResolvedValue(resolution);
  mocks.apply.mockImplementationOnce((pick: { items: Row[] }) => pick.items[0]);
  mocks.apply.mockImplementationOnce((pick: { items: Row[]; ignoreFocusOut: boolean }) => {
    expect(pick.items[0]?.label).toBe(apply);
    expect(pick.ignoreFocusOut).toBe(true);
    return pick.items[0];
  });
  const services = {
    storage, state, repo, settings: { ignoreTarget: "none" }, engine,
  } as Services;

  await syncCommand(mode, services);

  expect(mocks.draft).toHaveBeenCalledOnce();
  expect(mocks.information).toHaveBeenCalledWith(notification);
  expect(await readFile(join(root, dest), "utf8")).toBe("resolved\n");
  const backupDir = join(storage, "backups", project.id);
  const [backup] = await readdir(backupDir);
  expect(await readFile(join(backupDir, backup, dest), "utf8")).toBe("workspace\n");
  expect(await git("show", "HEAD:" + repoPath)).toBe(mode === "sync" ? "resolved\n" : "remote\n");
  expect(push).toHaveBeenCalledTimes(mode === "sync" ? 1 : 0);
  if (mode === "sync") {
    expect((await state.readBaseline(project.id)).baseCommit).toBe((await git("rev-parse", "HEAD")).trim());
    await syncCommand("sync", services);
    expect(mocks.information).toHaveBeenLastCalledWith("Already up to date");
    expect(mocks.draft).toHaveBeenCalledOnce();
  }
});
