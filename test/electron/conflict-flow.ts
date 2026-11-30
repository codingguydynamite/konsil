import assert from "node:assert/strict";
import { appendFile, readFile, writeFile, mkdir, readdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import * as vscode from "vscode";
import { SyncEngine } from "../../src/core/sync-engine";
import { StateStore } from "../../src/core/state";
import { runGit } from "../../src/git/git";
import { PrivateRepo } from "../../src/git/private-repo";

async function git(cwd: string, ...args: string[]): Promise<void> {
  assert.equal((await runGit(args, { cwd })).code, 0, "Local fixture git " + args[0] + " succeeds");
}

async function waitForDraft(selectReview = false): Promise<vscode.TextEditor> {
  for (let retry = 0; retry < 100; retry++) {
    const editor = vscode.window.activeTextEditor;
    if (editor?.document.getText().includes("<<<<<<<<<<<<<<< Workspace")) return editor;
    if (selectReview) await vscode.commands.executeCommand("workbench.action.acceptSelectedQuickOpenItem");
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("The conflict draft did not open");
}

async function waitForComparison(expected: string): Promise<vscode.TabInputTextDiff> {
  for (let retry = 0; retry < 60; retry++) {
    for (const group of vscode.window.tabGroups.all) {
      for (const tab of group.tabs) {
        const input = tab.input;
        if (!(input instanceof vscode.TabInputTextDiff) || input.modified.scheme !== "pacm" ||
          !input.modified.path.includes("/Private profile/")) continue;
        const doc = await vscode.workspace.openTextDocument(input.modified);
        if (doc.getText().includes(expected)) return input;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("The side-by-side comparison did not show the selected conflict");
}

async function waitForStatusPreview(): Promise<vscode.TabInputTextDiff> {
  for (let retry = 0; retry < 60; retry++) {
    const tab = vscode.window.tabGroups.all.flatMap((group) => group.tabs)
      .find((entry) => entry.label.startsWith("Read-only preview"));
    if (tab?.input instanceof vscode.TabInputTextDiff) return tab.input;
    await vscode.commands.executeCommand("workbench.action.acceptSelectedQuickOpenItem");
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("Show Status did not open the labeled conflict diff");
}

export async function testConflictFlow(): Promise<void> {
  const storage = process.env.PACM_TEST_STORAGE;
  const folder = vscode.workspace.workspaceFolders?.[0];
  assert.ok(storage && folder);
  const workspace = folder.uri.fsPath;
  const remote = join(dirname(workspace), "remote.git");
  const seed = join(dirname(workspace), "seed");
  const repo = new PrivateRepo(join(storage, "repo"), "main");
  await mkdir(seed);
  await git(workspace, "init", "--bare", "--initial-branch=main", remote);
  await git(seed, "init", "--initial-branch=main");
  await git(seed, "config", "core.autocrlf", "false");
  await git(seed, "config", "user.name", "Test author");
  await git(seed, "config", "user.email", "test@example.test");
  const files = join(seed, "profiles", "main", "files");
  await mkdir(files, { recursive: true });
  await writeFile(join(seed, "pacm.json"), '{"version":1}');
  await writeFile(join(dirname(files), "profile.json"), '{"version":1,"description":"","extends":[]}');
  const dest = "AGENTS.md";
  const parent = "Introduction\n";
  const context = "\nSection A\nSection B\nSection C\nSection D\n\n";
  const end = "\nConclusion\n";
  const source = (first: string, second: string) => parent + first + context + second + end;
  await writeFile(join(files, dest), source("First base", "Second base"));
  await git(seed, "add", ".");
  await git(seed, "commit", "-m", "Seed profile");
  await git(seed, "push", remote, "main");
  await mkdir(storage, { recursive: true });
  await repo.connect(remote, { name: "Test reader", email: "reader@example.test" });

  const state = new StateStore(storage);
  const workspaceUri = folder.uri.toString();
  const project = { id: state.projectIdFor(workspaceUri), workspaceUri, profileId: "main", linkedAt: "" };
  await state.saveProject(project);
  const engine = new SyncEngine(state, repo, {
    workspaceRoot: workspace, storage, remote, patterns: [dest], excludes: [],
  }, { review: async () => [] }, () => false);
  assert.equal((await engine.sync(project, "pull")).status, "pulled");
  const local = source("First local", "Second local");
  await writeFile(join(workspace, dest), local);
  await writeFile(join(files, dest), source("First profile", "Second profile"));
  await git(seed, "add", ".");
  await git(seed, "commit", "-m", "Update profile");
  await git(seed, "push", remote, "main");
  await vscode.workspace.getConfiguration("privateAiConfig").update("repositoryUrl", remote, vscode.ConfigurationTarget.Global);

  const review = vscode.commands.executeCommand("privateAiConfig.reviewConflict", workspaceUri, dest);
  const editor = await waitForDraft();
  const draft = editor.document;
  assert.equal(editor.selection.active.line, 1, "Opens on the first conflict in the native editor");
  const firstComparison = await waitForComparison("First profile");
  assert.equal(vscode.window.activeTextEditor?.document.uri.toString(), draft.uri.toString(), "Keeps the editable draft focused");
  assert.match((await vscode.workspace.openTextDocument(firstComparison.original)).getText(), /First local/);
  assert.doesNotMatch((await vscode.workspace.openTextDocument(firstComparison.modified)).getText(), /Second profile/);
  async function actions(): Promise<vscode.CodeLens[]> {
    return await vscode.commands.executeCommand<vscode.CodeLens[]>("vscode.executeCodeLensProvider", draft.uri, 30);
  }
  async function invoke(title: string): Promise<void> {
    const action = (await actions()).find((lens) => lens.command?.title === title)?.command;
    assert.ok(action, title + " is offered in the draft");
    await vscode.commands.executeCommand(action.command, ...(action.arguments ?? []));
  }
  assert.equal((await actions()).filter((lens) => lens.command?.title.startsWith("Conflict ") && lens.command?.title.includes(" of ")).length, 2);
  await invoke("Next conflict");
  assert.ok(editor.selection.active.line > 1);
  const secondComparison = await waitForComparison("Second profile");
  assert.equal(secondComparison.modified.toString(), firstComparison.modified.toString(), "Next conflict updates the same diff");
  await invoke("Use profile block");
  assert.match(draft.getText(), /First profile/);
  await invoke("Keep workspace block");
  assert.equal(draft.getText(), source("First profile", "Second local"));
  assert.equal(await readFile(join(workspace, dest), "utf8"), local);
  await invoke("Use this file");
  await new Promise((resolve) => setTimeout(resolve, 250));
  await vscode.commands.executeCommand("workbench.action.closeQuickOpen");
  await Promise.race([review, new Promise((_, reject) => {
    setTimeout(() => reject(new Error("The sync review did not close")), 5_000).unref();
  })]);
  assert.equal(await readFile(join(workspace, dest), "utf8"), local, "Cancel keeps the workspace file unchanged");

  await vscode.commands.executeCommand("notifications.clearAll");
  const preview = vscode.commands.executeCommand("privateAiConfig.showStatus");
  const difference = await waitForStatusPreview();
  assert.equal(difference.modified.scheme, "pacm");
  assert.equal((await vscode.workspace.openTextDocument(difference.original)).getText(), local);
  assert.equal((await vscode.workspace.openTextDocument(difference.modified)).getText(), source("First profile", "Second profile"));
  await vscode.commands.executeCommand("notifications.focusToasts");
  await vscode.commands.executeCommand("notification.acceptPrimaryAction");
  const resolvedFromStatus = await waitForDraft();
  assert.equal(resolvedFromStatus.document.uri.scheme, "file", "Resolve in Sync opens an editable draft");
  const draftTab = vscode.window.tabGroups.all.flatMap((group) => group.tabs).find((tab) =>
    tab.input instanceof vscode.TabInputText && tab.input.uri.toString() === resolvedFromStatus.document.uri.toString());
  assert.ok(draftTab);
  await vscode.window.tabGroups.close(draftTab, true);
  await new Promise((resolve) => setTimeout(resolve, 250));
  await vscode.commands.executeCommand("workbench.action.closeQuickOpen");
  await Promise.race([preview, new Promise((_, reject) => {
    setTimeout(() => reject(new Error("The status review did not close")), 5_000).unref();
  })]);

  await writeFile(join(workspace, dest), source("First base", "Second base"));
  await git(workspace, "init", "--initial-branch=main");
  await git(workspace, "config", "user.name", "Client author");
  await git(workspace, "config", "user.email", "client@example.test");
  await appendFile(join(workspace, ".git", "info", "exclude"), "\n/AGENTS.md\n");
  await writeFile(join(workspace, "project.txt"), "First project commit\n");
  await git(workspace, "add", "project.txt");
  await git(workspace, "commit", "-m", "Seed client");

  type Repository = { status(): Promise<void> };
  type GitExports = { getAPI(version: 1): { openRepository(uri: vscode.Uri): Promise<Repository | null> } };
  const builtInGit = vscode.extensions.getExtension<GitExports>("vscode.git");
  assert.ok(builtInGit);
  const gitApi = (await builtInGit.activate()).getAPI(1);
  const client = await gitApi.openRepository(folder.uri);
  assert.ok(client, "VS Code can observe the client Git repository");
  await client.status();
  await vscode.workspace.getConfiguration("privateAiConfig").update("sync.afterGitChange", "pull", vscode.ConfigurationTarget.Global);

  await writeFile(join(workspace, "project.txt"), "Second project commit\n");
  await git(workspace, "add", "project.txt");
  await git(workspace, "commit", "-m", "Advance client");
  await client.status();
  const incoming = source("First profile", "Second profile");
  await waitForWorkspaceFile(join(workspace, dest), incoming,
    "The Git watcher did not pull clean profile updates after the client commit");

  const workspaceFile = join(workspace, dest);
  const localEdit = source("Next workspace edit", "Second profile");
  const remoteEdit = source("Next profile edit", "Second profile");
  const resolution = source("Final resolution", "Second profile");
  await writeFile(workspaceFile, localEdit);
  await writeFile(join(files, dest), remoteEdit);
  await git(seed, "add", ".");
  await git(seed, "commit", "-m", "Create a new conflict");
  await git(seed, "push", remote, "main");

  const publish = vscode.commands.executeCommand("privateAiConfig.sync");
  const draftEditor = await waitForDraft(true);
  const resultDoc = draftEditor.document;
  await waitForComparison("Next profile edit");
  assert.ok(await draftEditor.edit((builder) => builder.replace(
    new vscode.Range(resultDoc.positionAt(0), resultDoc.positionAt(resultDoc.getText().length)), resolution,
  )));
  assert.ok(await resultDoc.save());
  assert.equal(await readFile(workspaceFile, "utf8"), localEdit);
  const useLenses = await vscode.commands.executeCommand<vscode.CodeLens[]>("vscode.executeCodeLensProvider", resultDoc.uri, 30);
  const use = useLenses.find((lens) => lens.command?.title === "Use this file")?.command;
  assert.ok(use);
  await vscode.commands.executeCommand(use.command, ...(use.arguments ?? []));
  assert.equal(await readFile(workspaceFile, "utf8"), localEdit, "The resolution waits for final review");

  await waitForWorkspaceFile(workspaceFile, resolution, "The final review did not apply the accepted draft", true);
  await publish;
  await git(seed, "pull", "--ff-only", remote, "main");
  assert.equal(await readFile(join(files, dest), "utf8"), resolution, "Sync publishes the resolution to the private remote");
  const baseline = await state.readBaseline(project.id);
  const remoteHead = await runGit(["rev-parse", "HEAD"], { cwd: seed });
  assert.equal(baseline.baseCommit, remoteHead.stdout.trim());
  const backups = join(storage, "backups", project.id);
  const previous = await Promise.all((await readdir(backups)).map((run) => readFile(join(backups, run, dest), "utf8")));
  assert.ok(previous.includes(localEdit), "Sync backs up the workspace version");

  await Promise.race([vscode.commands.executeCommand("privateAiConfig.sync"), new Promise((_, reject) => {
    setTimeout(() => reject(new Error("The resolved conflict returned on the next sync")), 5_000).unref();
  })]);
  assert.deepEqual(await state.readBaseline(project.id), baseline);
}

async function waitForWorkspaceFile(file: string, expected: string, failure: string, acceptReview = false): Promise<void> {
  for (let retry = 0; retry < 100; retry++) {
    if (await readFile(file, "utf8") === expected) return;
    if (acceptReview) await vscode.commands.executeCommand("workbench.action.acceptSelectedQuickOpenItem");
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(failure);
}
