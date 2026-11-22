import * as vscode from "vscode";
import { analyze, isConsistencyTextPath, type ConsistencyFile } from "../ai/consistency";
import { getAiProvider } from "./ai-services";
import { readIfExists } from "../core/fsx";
import { contentHash, normalizeEol } from "../core/hash";
import { listTracked } from "../core/ignore";
import { resolveInside } from "../core/paths";
import { Blocked } from "../core/profile-ops";
import { effectiveFiles } from "../core/profiles";
import { scanWorkspace } from "../core/scanner";
import { showConsistencyReport } from "./report";
import { folder, type Services } from "./services";

async function collectManagedText(s: Services, root: string, profileId: string): Promise<ConsistencyFile[]> {
  const [tracked, profileFiles] = await Promise.all([
    listTracked(root),
    effectiveFiles(s.repo.repoDir, profileId),
  ]);
  const { files, skipped } = await scanWorkspace(root, {
    patterns: s.settings.patterns,
    excludes: s.settings.excludes,
    extraDests: profileFiles.map(({ dest }) => dest),
    isTracked: (dest) => tracked.has(dest),
  });
  if (skipped.some(({ reason }) => reason === "file-limit")) throw new Error("Workspace scan file limit reached");

  const managed: ConsistencyFile[] = [];
  for (const [dest, file] of files) {
    if (file.binary || !isConsistencyTextPath(dest)) continue;
    const bytes = await readIfExists(await resolveInside(root, dest));
    if (!bytes || contentHash(bytes) !== file.hash) throw new Error("Workspace changed during analysis");
    managed.push({ dest, text: Buffer.from(normalizeEol(bytes)).toString("utf8") });
  }
  return managed;
}

export async function runConsistencyAnalysis(
  s: Services,
  root: string,
  profileId: string,
): Promise<void> {
  const provider = await getAiProvider(s);
  if (!provider) return;

  const files = await collectManagedText(s, root, profileId);
  const result = await analyze(provider, files, s.settings.ai.maxContextTokens * 3);
  if (result.error) {
    void vscode.window.showWarningMessage(result.error);
    return;
  }
  await showConsistencyReport(result);
}

export async function analyzeConsistencyCommand(s: Services): Promise<void> {
  const selected = await folder();
  if (!selected) return;
  if (!(await s.repo.isConnectedTo(s.settings.remote))) throw new Blocked("not-connected");
  const projects = await s.state.listProjects({ readOnly: true });
  const project = projects.find(({ workspaceUri }) => workspaceUri === selected.uri.toString());
  if (!project) throw new Blocked("not-linked");
  await runConsistencyAnalysis(s, selected.uri.fsPath, project.profileId);
}
