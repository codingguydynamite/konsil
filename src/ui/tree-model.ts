import type { Action, Project, SyncPlan } from "../core/types";

type Command =
  | "connectRepository"
  | "disconnectRepository"
  | "createProfile"
  | "linkProject"
  | "unlinkProject"
  | "sync"
  | "pull"
  | "showStatus"
  | "analyzeConsistency"
  | "openRepository"
  | "refresh";

export interface TreeNode {
  label: string;
  description?: string;
  children?: TreeNode[];
  command?: `privateAiConfig.${Command}`;
}

export interface TreeModel {
  nodes: TreeNode[];
  statusText?: string;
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
