import { fail, runGit, validateRemoteUrl } from "./git";

const HEAD_PREFIX = "refs/heads/";

export async function isBranchName(branch: string): Promise<boolean> {
  if (!branch || branch.startsWith("-") || branch.includes("@{")) return false;
  const result = await runGit(["check-ref-format", "--branch", branch]);
  return result.code === 0 && result.stdout.trim() === branch;
}

export async function listRemoteBranches(remote: string): Promise<string[]> {
  validateRemoteUrl(remote);
  const result = await runGit(["ls-remote", "--heads", "--", remote], { timeoutMs: 300_000 });
  if (result.code !== 0) fail("Could not list branches for the private repository");
  const branches = result.stdout.split(/\r?\n/).map((line) => line.split("\t")[1]);
  return branches.filter((ref) => ref?.startsWith(HEAD_PREFIX)).map((ref) => ref.slice(HEAD_PREFIX.length));
}
