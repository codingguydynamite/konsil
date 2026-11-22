import { constants } from "node:fs";
import { lstat, open, type FileHandle } from "node:fs/promises";
import { resolveInside } from "../core/paths";
import { scanSecrets } from "../core/secrets";
import { runGit } from "../git/git";

const candidates = [
  "package.json",
  "tsconfig.json",
  "pyproject.toml",
  "go.mod",
  "Cargo.toml",
  "pom.xml",
  "README.md",
];
const fileSizeLimit = 50_000;
const charsPerToken = 3;

type IgnoreCheck = (dest: string) => boolean | Promise<boolean>;

async function readSmallFile(handle: FileHandle): Promise<Buffer | undefined> {
  const bytes = Buffer.alloc(fileSizeLimit);
  let length = 0;
  while (length < bytes.length) {
    const { bytesRead } = await handle.read(bytes, length, bytes.length - length, length);
    if (bytesRead === 0) return bytes.subarray(0, length);
    length += bytesRead;
  }
  return undefined;
}

async function readCandidate(root: string, dest: string, isIgnored: IgnoreCheck): Promise<string | undefined> {
  try {
    const path = await resolveInside(root, dest);
    const initial = await lstat(path);
    if (!initial.isFile() || initial.size >= fileSizeLimit || await isIgnored(dest)) return;

    // Keep the read bounded and verify that the opened file still matches the
    // regular file inspected before Git ran, including on Windows.
    const handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    try {
      const opened = await handle.stat();
      if (!opened.isFile() || opened.size >= fileSizeLimit ||
          opened.dev !== initial.dev || opened.ino !== initial.ino) return;
      const bytes = await readSmallFile(handle);
      const current = await lstat(path);
      if (!current.isFile() || current.size >= fileSizeLimit ||
          current.dev !== opened.dev || current.ino !== opened.ino) return;
      return bytes?.toString("utf8");
    } finally {
      await handle.close();
    }
  } catch {
    // A disappeared, replaced, ignored, or unreadable candidate contributes no context.
    return undefined;
  }
}

export async function collectContext(
  workspaceRoot: string,
  charBudget: number,
  isIgnored: IgnoreCheck,
): Promise<string> {
  const limit = Math.floor(charBudget / 4);
  if (!(limit > 0)) return "";

  let context = "";
  for (const dest of candidates) {
    const heading = (context ? "\n\n" : "") + "[" + dest + "]\n";
    const available = limit - context.length - heading.length;
    if (available <= 0) continue;

    const text = await readCandidate(workspaceRoot, dest, isIgnored);
    if (!text || scanSecrets(text).length > 0) continue;
    const content = dest === "README.md" ? text.split(/\r\n?|\n/).slice(0, 200).join("\n") : text;
    // Drop a trailing high surrogate if the character budget cuts through it.
    const snippet = content.slice(0, available).replace(/[\uD800-\uDBFF]$/, "");
    if (snippet) context += heading + snippet;
  }
  return context;
}

async function clientIgnoreCheck(workspaceRoot: string): Promise<IgnoreCheck | undefined> {
  const git = await runGit(["rev-parse", "--is-inside-work-tree"], { cwd: workspaceRoot });
  if (git.code === 0 && git.stdout.trim() === "true") {
    return async (dest) => {
      const result = await runGit(["check-ignore", "-q", "--", dest], { cwd: workspaceRoot });
      // Only exit 1 confirms the candidate is not ignored.
      return result.code !== 1;
    };
  }
  if (git.code === 128 && /^fatal: not a git repository\b/.test(git.stderr)) return () => false;
  return undefined;
}

export async function collectProjectContext(
  workspaceRoot: string,
  settings: { includeProjectContext: boolean; maxContextTokens: number },
): Promise<string | undefined> {
  if (!settings.includeProjectContext) return;
  try {
    const isIgnored = await clientIgnoreCheck(workspaceRoot);
    if (isIgnored) return (await collectContext(workspaceRoot, settings.maxContextTokens * charsPerToken, isIgnored)) || undefined;
  } catch {
    // When Git cannot confirm the ignore rules, omit optional context.
    return undefined;
  }
}
