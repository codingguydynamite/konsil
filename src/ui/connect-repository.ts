import * as vscode from "vscode";
import { Blocked, withLock } from "../core/profile-ops";
import { isBranchName, listRemoteBranches } from "../git/branches";
import { runGit, validateRemoteUrl } from "../git/git";
import { PrivateRepo, type GitIdentity } from "../git/private-repo";
import { type Services } from "./services";

interface Connection {
  remote: string;
  branch: string;
}

const connectionKey = "lastRepositoryConnection";
const ui = vscode.window;

function rememberConnection(s: Services, connection: Connection): Thenable<void> {
  return s.ctx.globalState.update(connectionKey, connection);
}

async function selectBranch(remote: string, configured: string): Promise<string | undefined> {
  const title = "Connect Repository (2/2)";
  let branches: string[];
  try {
    branches = await ui.withProgress(
      { location: vscode.ProgressLocation.Window, title: "Finding repository branches" },
      () => listRemoteBranches(remote),
    );
  } catch {
    await ui.showWarningMessage("Could not list branches. Check the repository address and your Git authentication.");
    return;
  }

  if (branches.length) {
    const items = branches.map((branch) => ({ label: branch, branch, description: branch === configured ? "Configured branch" : undefined }));
    items.sort((a, b) => Number(b.branch === configured) - Number(a.branch === configured));
    const selected = await ui.showQuickPick(
      [...items, { label: "Enter branch name…", branch: "", description: undefined }],
      { title, placeHolder: "Choose the branch that will hold your configuration files" },
    );
    if (!selected || selected.branch) return selected?.branch;
  }

  return ui.showInputBox({
    title,
    prompt: branches.length ? "Enter an existing branch name" : "Name the first branch to initialize in this empty repository",
    value: configured,
    validateInput: async (value) => {
      if (!(await isBranchName(value))) return "Enter a valid Git branch name";
      if (branches.length && !branches.includes(value)) return "This branch does not exist in the repository";
    },
  });
}

async function existingIdentity(s: Services): Promise<boolean> {
  const cwd = await s.repo.isCloned() ? s.repo.repoDir : s.storage;
  const result = await runGit(["config", "--get-regexp", "^user\\.(name|email)$"], { cwd });
  return result.code === 0;
}

async function askIdentity(): Promise<GitIdentity | undefined> {
  const name = await ui.showInputBox({ prompt: "Git author name for the private clone" });
  if (!name) return;
  const email = await ui.showInputBox({ prompt: "Git author email for the private clone" });
  return email ? { name, email } : undefined;
}

export async function connectRepository(s: Services): Promise<void> {
  const mostRecent = s.ctx.globalState.get<Connection>(connectionKey);
  const remote = await ui.showInputBox({
    title: "Connect Repository (1/2)",
    prompt: "Private Git repository URL or local path",
    placeHolder: "https://host/team/ai-config.git",
    value: s.settings.remote || mostRecent?.remote,
    validateInput: (value) => {
      try { validateRemoteUrl(value); }
      catch { return "Enter a supported remote without embedded credentials"; }
    },
  });
  if (!remote) return;
  const branch = await selectBranch(remote, s.settings.branch);
  if (!branch) return;

  await withLock(s.storage, async () => {
    const cloned = await s.repo.isCloned();
    if (cloned && !(await s.repo.isConnectedTo(remote))) {
      await ui.showWarningMessage("Disconnect the current repository first.");
      return;
    }
    if (cloned && (await s.repo.checkedOutBranch()) !== branch) {
      await ui.showWarningMessage("The clone is on another branch. Disconnect it before choosing a different branch.");
      return;
    }
    const previous = s.ctx.globalState.get<Connection>(connectionKey) ?? s.settings;
    const differentBranch = branch !== previous.branch;
    const differentRemote = remote !== previous.remote;
    if ((differentBranch || differentRemote) && (await s.state.listProjects({ readOnly: true })).length) {
      await ui.showWarningMessage("Unlink existing projects before changing the configuration repository or branch.");
      return;
    }

    let identity: GitIdentity | undefined;
    if (!(await existingIdentity(s))) {
      identity = await askIdentity();
      if (!identity) return;
    }
    const repo = new PrivateRepo(s.repo.repoDir, branch);
    await repo.connect(remote, identity);
    const config = vscode.workspace.getConfiguration("privateAiConfig");
    await config.update("defaultBranch", branch, vscode.ConfigurationTarget.Global);
    await config.update("repositoryUrl", remote, vscode.ConfigurationTarget.Global);
    await rememberConnection(s, { remote, branch });
    void ui.showInformationMessage("Private repository connected.");
  });
}

export async function rememberDisconnectedSource(s: Services): Promise<void> {
  const branch = await s.repo.checkedOutBranch();
  if (!branch) throw new Blocked("clone-wrong-branch");
  await rememberConnection(s, { remote: s.settings.remote, branch });
}
