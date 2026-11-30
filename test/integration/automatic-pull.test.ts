import { readdir, readFile, unlink } from "node:fs/promises";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import type { SyncPlan } from "../../src/core/types";
import { createRemote, rawClone } from "../helpers/remote";
import { developer } from "../helpers/developer";

const dest = "AGENTS.md";
async function setup() {
  const remote = await createRemote();
  const author = await rawClone(remote);
  const profile = "profiles/main/";
  await author.write(profile + "profile.json", JSON.stringify({ version: 1, description: "", extends: [] }));
  async function publish(text?: string) {
    if (text === undefined) await unlink(join(author.dir, profile, "files", dest));
    else await author.write(profile + "files/" + dest, text);
    const tip = await author.commitAll("Update profile");
    await author.push();
    return tip;
  }
  await publish("base\n");
  const d = await developer("reader", remote);
  await d.pull();
  return { ...d, publish };
}

it("fetches in review mode without changing the workspace or baseline", async () => {
  const d = await setup();
  const baseline = await d.baseline();
  const tip = await d.publish("remote\n");
  const onPlan = vi.fn<(plan: SyncPlan) => void>();
  expect((await d.engine.checkAfterGitChange(d.project, {
    autoPull: false, onPlan, canApply: async () => true,
  })).status).toBe("cancelled");
  expect(onPlan.mock.calls[0][0].items[0].action).toBe("UPDATE_WORKSPACE");
  const bytes = await d.repo.readFile("profiles/main/files/" + dest);
  expect(Buffer.from(bytes ?? []).toString("utf8")).toBe("remote\n");
  expect((await d.baseline()).baseCommit).not.toBe(tip);
  expect(await d.baseline()).toEqual(baseline);
  expect(await d.read(dest)).toBe("base\n");
});

it("applies clean remote updates with a backup and records the verified baseline", async () => {
  const d = await setup();
  const tip = await d.publish("remote\n");
  const onPlan = vi.fn();
  expect((await d.engine.checkAfterGitChange(d.project, {
    autoPull: true, onPlan, canApply: async () => true,
  })).status).toBe("pulled");
  expect(onPlan).toHaveBeenCalledOnce();
  expect(await d.read(dest)).toBe("remote\n");
  expect((await d.baseline()).baseCommit).toBe(tip);
  const parent = join(d.storage, "backups", d.project.id);
  const [run] = await readdir(parent);
  expect(await readFile(join(parent, run, dest), "utf8")).toBe("base\n");
});

it.each(["conflict", "deletion", "unsafe"] as const)("defers %s to explicit review", async (reason) => {
  const d = await setup();
  const baseline = await d.baseline();
  if (reason === "conflict") await d.write(dest, "local\n");
  await d.publish(reason === "deletion" ? undefined : "remote\n");
  const onPlan = vi.fn();
  expect((await d.engine.checkAfterGitChange(d.project, {
    autoPull: true, onPlan, canApply: async () => reason !== "unsafe",
  })).status).toBe("cancelled");
  expect(onPlan).toHaveBeenCalledOnce();
  expect(await d.read(dest)).toBe(reason === "conflict" ? "local\n" : "base\n");
  expect(await d.baseline()).toEqual(baseline);
});
