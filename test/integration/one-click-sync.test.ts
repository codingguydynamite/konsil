import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { beforeEach, expect, it, vi } from "vitest";
import { StateStore } from "../../src/core/state";
import { SyncEngine } from "../../src/core/sync-engine";
import type { SyncUi } from "../../src/core/types";
import { runGit } from "../../src/git/git";
import { PrivateRepo } from "../../src/git/private-repo";
import type { Services } from "../../src/ui/services";
import { syncCommand } from "../../src/ui/sync-command";
import { tempDir } from "../helpers/temp";

const mocks = vi.hoisted(() => ({
  folder: vi.fn(), createQuickPick: vi.fn(), information: vi.fn(), warning: vi.fn(),
}));
vi.mock("../../src/ui/services", () => ({ folder: mocks.folder }));
vi.mock("vscode", () => ({
  ThemeIcon: class {},
  window: {
    createQuickPick: mocks.createQuickPick,
    showInformationMessage: mocks.information,
    showWarningMessage: mocks.warning,
  },
}));

const dest = "AGENTS.md";
const profile = "profiles/main/";
const original = "top\nmiddle\nbottom\n";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.createQuickPick.mockImplementation(() => { throw new Error("Unexpected review"); });
});

async function setup(hasUnsavedChanges?: (dest: string) => boolean) {
  const root = await tempDir();
  const storage = await tempDir();
  const author = await tempDir();
  const bare = await tempDir();
  const bundle = join(storage, "remote.bundle");
  const outgoing = join(storage, "outgoing.bundle");
  const git = async (cwd: string, ...args: string[]) => {
    const result = await runGit(args, { cwd });
    expect(result.code, args.join(" ")).toBe(0);
    return result.stdout;
  };
  const write = async (path: string, text: string) => {
    const file = join(root, path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, text);
  };
  await git(bare, "init", "--bare", "--initial-branch=main");
  await git(author, "init", "--initial-branch=main");
  await git(author, "config", "core.autocrlf", "false");
  const files = join(author, profile, "files");
  await mkdir(files, { recursive: true });
  await writeFile(join(author, profile, "profile.json"), '{"version":1,"description":"","extends":[]}');
  // Bundles move real commits to and from the local bare remote without a transport subprocess.
  async function transfer(source: string) {
    await git(source, "bundle", "create", outgoing, "refs/heads/main");
    await git(bare, "fetch", outgoing, "main:main");
    await git(bare, "bundle", "create", bundle, "refs/heads/main");
  }
  async function publish(text: string) {
    await writeFile(join(files, dest), text);
    await git(author, "add", "profiles");
    await git(author, "-c", "user.name=Test author", "-c", "user.email=test@example.test",
      "-c", "commit.gpgsign=false", "commit", "-m", "Update profile");
    await transfer(author);
    return remoteHead();
  }
  const remoteHead = async () => (await git(bare, "rev-parse", "HEAD")).trim();
  await publish(original);
  const repo = new PrivateRepo(join(storage, "repo"), "main");
  await repo.connect(bundle);
  await git(repo.repoDir, "config", "user.name", "Reader");
  await git(repo.repoDir, "config", "user.email", "reader@example.test");
  vi.spyOn(repo, "push").mockImplementation(async () => {
    await transfer(repo.repoDir);
    return "ok";
  });
  const state = new StateStore(storage);
  const workspaceUri = pathToFileURL(root).href;
  const project = { id: state.projectIdFor(workspaceUri), workspaceUri, profileId: "main", linkedAt: "" };
  await state.saveProject(project);
  const settings = { storage, remote: bundle, patterns: [dest, "CLAUDE.md", "GEMINI.md"], excludes: [] };
  await new SyncEngine(state, repo, settings, { review: async () => [] }, () => false).sync(project, "pull");
  mocks.folder.mockResolvedValue({ uri: { fsPath: root, toString: () => workspaceUri } });
  const services = {
    storage, state, repo, settings: { ...settings, ignoreTarget: "none" },
    engine: (workspaceRoot: string, ui: SyncUi) => new SyncEngine(state, repo,
      { ...settings, workspaceRoot, hasUnsavedChanges }, ui, () => false),
  } as unknown as Services;
  return {
    storage, project, publish, remoteHead, write,
    read: (path: string) => readFile(join(root, path), "utf8"),
    readRemote: (path: string) => git(bare, "show", "HEAD:" + profile + "files/" + path),
    baseline: () => state.readBaseline(project.id),
    sync: (name: "sync" | "showStatus" = "sync") => syncCommand(name, services),
  };
}

it("fetches remote-only updates without preview and backs up the previous workspace file", async () => {
  const d = await setup();
  const tip = await d.publish("updated\n");

  await d.sync();

  expect(await d.read(dest)).toBe("updated\n");
  expect((await d.baseline()).baseCommit).toBe(tip);
  const backups = join(d.storage, "backups", d.project.id);
  const [run] = await readdir(backups);
  expect(await readFile(join(backups, run, dest), "utf8")).toBe(original);
  expect(mocks.createQuickPick).not.toHaveBeenCalled();
});

it("publishes a local-only edit and adding a file with one Sync", async () => {
  const d = await setup();
  await d.write(dest, "local\n");
  await d.write("CLAUDE.md", "new file\n");

  await d.sync();
  expect(await d.readRemote(dest)).toBe("local\n");
  expect(await d.readRemote("CLAUDE.md")).toBe("new file\n");
  expect((await d.baseline()).baseCommit).toBe(await d.remoteHead());
  await d.sync();
  expect(mocks.information).toHaveBeenLastCalledWith("Already up to date");
  expect(mocks.createQuickPick).not.toHaveBeenCalled();
});

it("merges independent edits to the same file and publishes the result", async () => {
  const d = await setup();
  await d.publish("remote\nmiddle\nbottom\n");
  await d.write(dest, "top\nmiddle\nlocal\n");

  await d.sync();
  expect(await d.read(dest)).toBe("remote\nmiddle\nlocal\n");
  expect(await d.readRemote(dest)).toBe(await d.read(dest));
  expect(mocks.createQuickPick).not.toHaveBeenCalled();
});

it("reviews the conflict only and leaves both sides alone when cancelled", async () => {
  const d = await setup();
  await d.publish("remote\n");
  await d.write(dest, "local\n");
  await d.write("CLAUDE.md", "safe addition\n");
  const baseline = await d.baseline();
  const hide = vi.fn();
  const items: { item?: { dest: string } }[] = [];
  mocks.createQuickPick.mockReturnValue({
    items,
    onDidHide: (listener: () => void) => hide.mockImplementation(listener),
    onDidTriggerButton() {}, onDidAccept() {}, dispose() {},
    show(this: { items: typeof items }) {
      expect(this.items.flatMap((row) => row.item?.dest ?? [])).toEqual([dest]);
      hide();
    },
  });

  await d.sync();

  expect(await d.baseline()).toEqual(baseline);
  expect(await d.read(dest)).toBe("local\n");
  expect(await d.readRemote(dest)).toBe("remote\n");
  expect(mocks.createQuickPick).toHaveBeenCalledOnce();
});

it("asks to save unsaved managed edits before overwriting a workspace file", async () => {
  const d = await setup((path) => path === dest);
  const baseline = await d.baseline();
  await d.publish("remote\n");

  await d.sync();

  expect(await d.read(dest)).toBe(original);
  expect(await d.baseline()).toEqual(baseline);
  expect(mocks.warning).toHaveBeenCalledWith(expect.stringMatching(/save.*AGENTS\.md/i));
  expect(mocks.createQuickPick).not.toHaveBeenCalled();
});

it("reports an empty Show Status preview without listing NONE rows", async () => {
  const d = await setup();

  await d.sync("showStatus");

  expect(mocks.information).toHaveBeenCalledWith("No pending changes in the local preview.");
  expect(mocks.createQuickPick).not.toHaveBeenCalled();
});
