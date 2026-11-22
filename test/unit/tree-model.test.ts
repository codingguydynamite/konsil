import { expect, it } from "vitest";
import type { Action, PlanItem } from "../../src/core/types";
import { buildTreeModel } from "../../src/ui/tree-model";

function file(dest: string, action: Action): PlanItem {
  return { dest, action, origin: "example", needsDecision: false, warnings: [] };
}

it("shows the disconnected repository and a connect action", () => {
  const view = buildTreeModel({ connected: false, remote: "" });

  expect(view.nodes.map(({ label, description }) => [label, description])).toEqual([
    ["Repository", "Disconnected"],
    ["Project", "No profile linked"],
    ["Files", "No managed files"],
    ["Actions", undefined],
  ]);
  expect(view.nodes[3].children).toContainEqual({ label: "Connect Repository", command: "privateAiConfig.connectRepository" });
  expect(view.statusText).toBeUndefined();
});

it("shows only the remote host and offers to link an unlinked folder", () => {
  const view = buildTreeModel({ connected: true, remote: "ssh://user@example.com/team/private.git" });

  expect(view.nodes[0].description).toBe("Connected · example.com");
  expect(view.nodes[1].description).toBe("No profile linked");
  expect(view.nodes[3].children).toContainEqual({ label: "Link Project", command: "privateAiConfig.linkProject" });
  expect(JSON.stringify(view)).not.toContain("user@");
  expect(JSON.stringify(view)).not.toContain("private.git");
  expect(view.statusText).toBeUndefined();
});

it("shows the linked profile, last sync, file states, and pending count", () => {
  const plan = {
    items: [
      file("AGENTS.md", "NONE"),
      file(".codex/local.md", "ADD_TO_REPO"),
      file(".codex/incoming.md", "UPDATE_WORKSPACE"),
    ],
    massDeletion: false,
  };
  const view = buildTreeModel({
    connected: true,
    remote: "C:/private/repo.git",
    project: { id: "project", workspaceUri: "file:///workspace", profileId: "example", linkedAt: "" },
    lastSync: "21 Nov 2026",
    plan,
    clientOwned: new Set(["CLAUDE.md"]),
    skipped: new Set(["CLAUDE.md", ".codex/Oversized.md"]),
  });

  expect(view.nodes[0].description).toBe("Connected · Local repository");
  expect(view.nodes[1]).toMatchObject({
    description: "example",
    children: [{ label: "Last sync", description: "21 Nov 2026" }],
  });
  expect(view.nodes[2].children).toHaveLength(5);
  expect(view.nodes[2].children).toEqual(expect.arrayContaining([
    { label: "AGENTS.md", description: "In sync" },
    { label: ".codex/local.md", description: "Local change" },
    { label: ".codex/incoming.md", description: "Remote change" },
    { label: "CLAUDE.md", description: "Client-owned" },
    { label: ".codex/Oversized.md", description: "Skipped" },
  ]));
  expect(view.nodes[3].children).toContainEqual({ label: "Sync", command: "privateAiConfig.sync" });
  expect(view.statusText).toBe("example · 2 pending changes");
});
