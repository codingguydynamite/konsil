import { validateDestPath } from "../core/paths";
import type { Action, Project, SyncPlan } from "../core/types";
import type { SnapshotSkipReason } from "../core/sync-snapshot";

type Command =
  | "configureMcp"
  | "connectRepository"
  | "disconnectRepository"
  | "createProfile"
  | "linkProject"
  | "unlinkProject"
  | "sync"
  | "pull"
  | "showStatus"
  | "reviewConflict"
  | "bringBackIntoSync"
  | "analyzeConsistency"
  | "openRepository"
  | "refresh";

export interface TreeNode {
  label: string;
  description?: string;
  children?: TreeNode[];
  command?: `privateAiConfig.${Command}`;
  arguments?: string[];
  contextValue?: string;
  expanded?: boolean;
  icon?: string;
  tooltip?: string;
}

export interface TreeModel {
  nodes: TreeNode[];
  statusText?: string;
  workspaceUri?: string;
}

interface TreeInput {
  connected: boolean;
  remote: string;
  project?: Project;
  lastSync?: string;
  plan?: SyncPlan;
  clientOwned?: ReadonlySet<string>;
  skipped?: ReadonlySet<string>;
  previewUnavailable?: boolean;
}

const fileStates: Record<Action, string> = {
  NONE: "In sync",
  ADOPT: "Pending baseline",
  FORGET: "Pending removal",
  ADD_TO_WORKSPACE: "Remote change",
  UPDATE_WORKSPACE: "Remote change",
  DELETE_IN_WORKSPACE: "Remote change",
  ADD_TO_REPO: "Local change",
  UPDATE_REPO: "Local change",
  DELETE_IN_REPO: "Local change",
  MERGE: "Pending merge",
  MERGED: "Pending merge",
  CONFLICT: "Conflict",
};

function repositoryHost(remote: string): string | undefined {
  const scpHost = /^git@([a-z0-9.-]+):/i.exec(remote)?.[1];
  if (scpHost) return scpHost;
  if (remote.startsWith("/") || /^[A-Za-z]:[\\/]/.test(remote) || remote.startsWith("file://")) {
    return "Local repository";
  }
  try {
    const url = new URL(remote);
    if (url.protocol === "ssh:" || url.protocol === "https:") return url.hostname || undefined;
  } catch {
    return undefined;
  }
}

function repositoryLabel(remote: string): string | undefined {
  const host = repositoryHost(remote);
  if (!host || host === "Local repository") return host;
  const scp = /^git@[a-z0-9.-]+:\/*([^?#]*)/i.exec(remote);
  if (scp) return scp[1] ? `${host}/${scp[1]}` : host;
  const url = new URL(remote);
  return `${url.host}${url.pathname.replace(/\/$/, "")}`;
}

function action(label: string, command: Command): TreeNode {
  return { label, command: `privateAiConfig.${command}` };
}

function actions(connected: boolean, linked: boolean): TreeNode[] {
  const refresh = action("Refresh", "refresh");
  if (!connected) return [action("Connect Repository", "connectRepository"), refresh];

  const result = [action("Create Profile", "createProfile")];
  if (linked) {
    result.push(
      action("Sync", "sync"),
      action("Pull", "pull"),
      action("Show Status", "showStatus"),
      action("Unlink Project", "unlinkProject"),
    );
  } else {
    result.push(action("Link Project", "linkProject"));
  }
  result.push(action("Open Repository", "openRepository"), action("Disconnect Repository", "disconnectRepository"), refresh);
  return result;
}

export function buildTreeModel(input: TreeInput): TreeModel {
  const states = new Map(input.plan?.items.map(({ dest, action }) => [dest, fileStates[action]]));
  for (const dest of input.skipped ?? []) states.set(dest, "Skipped");
  for (const dest of input.clientOwned ?? []) states.set(dest, "Client-owned");

  const files = [...states.keys()].sort().map((dest) => ({ label: dest, description: states.get(dest) }));
  const pending = input.plan?.items.filter(({ dest, action }) =>
    action !== "NONE" && !input.skipped?.has(dest) && !input.clientOwned?.has(dest),
  ).length;
  const host = repositoryHost(input.remote);
  const connected = input.connected ? "Connected" : "Disconnected";
  const profile = input.project?.profileId;
  const fileSummary = input.previewUnavailable ? "Status unavailable" : files.length ? undefined : "No managed files";

  const nodes: TreeNode[] = [
    { label: "Repository", description: host ? connected + " · " + host : connected },
    {
      label: "Project",
      description: profile ?? "No profile linked",
      children: profile ? [{ label: "Last sync", description: input.lastSync ?? "Never" }] : undefined,
    },
    { label: "Files", description: fileSummary, children: files },
    { label: "Actions", children: actions(input.connected, Boolean(profile)) },
  ];

  let statusText: string | undefined;
  if (input.connected && profile) {
    const pendingText = pending === undefined ? "status unavailable" : `${pending} pending ${pending === 1 ? "change" : "changes"}`;
    statusText = profile + " · " + pendingText;
  }
  return { nodes, statusText };
}

interface PanelInput extends TreeInput {
  branch: string;
  branchMismatch?: boolean;
  skipReasons?: ReadonlyMap<string, SnapshotSkipReason>;
}

const skipLabels: Record<SnapshotSkipReason, string> = {
  "client-owned": "Tracked by project Git",
  "excluded": "Excluded by pattern",
  "reserved-name": "Reserved file name",
  "symlink": "Symbolic link",
  "depth-limit": "Folder depth limit",
  "file-limit": "Scan file limit",
  "too-large": "File exceeds 1 MB",
  "profile-path": "Unsupported path in profile",
};

export function buildPanelModel(input: PanelInput): TreeModel {
  const model = buildTreeModel(input);
  const [repository, project, files, commands] = model.nodes;
  repository.icon = "repo";
  if (input.connected) {
    const name = repositoryLabel(input.remote);
    if (name) repository.description = `Connected · ${name}`;
    repository.expanded = true;
    repository.children = [{ label: "Branch", description: input.branch, icon: "git-branch" }];
    if (input.branchMismatch) {
      repository.description = "Clone is on a different branch";
      repository.tooltip = "The clone must be on the configured branch to preview or sync files.";
    }
  } else {
    repository.label = "Connect Repository";
    repository.command = "privateAiConfig.connectRepository";
    repository.tooltip = "Choose a private Git repository and the branch that will store your configuration files.";
  }

  project.icon = "folder";
  project.expanded = true;
  if (input.connected && !input.project) {
    project.label = "Link Project";
    project.command = "privateAiConfig.linkProject";
    project.tooltip = "Choose the configuration profile for this workspace folder.";
  }

  const managed: TreeNode[] = [];
  const outside: TreeNode[] = [];
  for (const file of files.children ?? []) {
    file.icon = "file";
    const dest = file.label;
    if (input.clientOwned?.has(dest) || input.skipped?.has(dest)) {
      const reason = input.skipReasons?.get(dest) ?? (input.clientOwned?.has(dest) ? "client-owned" : undefined);
      file.description = reason ? skipLabels[reason] : "Skipped by sync";
      file.tooltip = `${dest}\n${file.description}`;
      if (input.project && (reason === "client-owned" || reason === "excluded")) {
        try {
          file.arguments = [input.project.workspaceUri, validateDestPath(dest)];
          file.command = "privateAiConfig.bringBackIntoSync";
          file.contextValue = "outsideSync";
        } catch {
          // Unsupported paths remain visible with their skip reason.
        }
      }
      outside.push(file);
    } else {
      file.tooltip = `${dest}\n${file.description}`;
      if (input.project && file.description === fileStates.CONFLICT) {
        file.command = "privateAiConfig.reviewConflict";
        file.arguments = [input.project.workspaceUri, dest];
        file.contextValue = "syncConflict";
        file.icon = "warning";
      }
      managed.push(file);
    }
  }
  files.expanded = true;
  files.icon = "files";
  files.children = [
    { label: "Managed by Private AI", description: String(managed.length), children: managed, expanded: true },
    { label: "Outside sync", description: String(outside.length), children: outside, expanded: true },
  ].filter(({ children }) => children.length);
  commands.icon = "tools";
  commands.expanded = true;
  const sync = commands.children?.find((node) => node.command === "privateAiConfig.sync");
  if (input.connected && input.project) commands.children?.push({label:"Connect External Agent",command:"privateAiConfig.configureMcp",icon:"plug"});
  if (sync && input.project) sync.arguments = [input.project.workspaceUri];
  if (!input.connected) commands.children = commands.children?.filter((node) => node.command !== repository.command);
  if (project.command) commands.children = commands.children?.filter((node) => node.command !== project.command);
  if (input.branchMismatch) commands.children = commands.children?.filter((node) => node.command !== "privateAiConfig.showStatus");
  return { ...model, workspaceUri: input.project?.workspaceUri };
}
