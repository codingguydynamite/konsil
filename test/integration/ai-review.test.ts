import { expect, it, vi } from "vitest";
import type { ExtensionContext } from "vscode";
import { SyncEngine } from "../../src/core/sync-engine";
import { ReviewUi } from "../../src/ui/review-ui";
import type { Services } from "../../src/ui/services";
import { readSettings } from "../../src/ui/settings";
import { developer } from "../helpers/developer";
import { FakeAiProvider } from "../helpers/fake-ai";
import { createRemote, rawClone } from "../helpers/remote";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

interface Button { tooltip: string }

const mocks = vi.hoisted(() => ({
  planAction: vi.fn(),
  showQuickPick: vi.fn(),
  proposalAction: vi.fn(),
  showDiff: vi.fn(),
  document: vi.fn(),
  showWarning: vi.fn(),
  complete: vi.fn(),
}));

vi.mock("vscode", () => ({
  ThemeIcon: class {},
  ViewColumn: { Beside: -2 },
  window: {
    createQuickPick: () => {
      let trigger: (button: Button) => void;
      const pick = {
        buttons: [] as Button[],
        onDidHide() {},
        onDidTriggerButton: (listener: typeof trigger) => { trigger = listener; },
        onDidAccept() {},
        show: () => {
          const action = mocks.planAction();
          const button = pick.buttons.find((entry) => entry.tooltip === action);
          if (!button) throw new Error("Unexpected plan action");
          trigger(button);
        },
        dispose() {},
      };
      return pick;
    },
    showQuickPick: mocks.showQuickPick,
    showInformationMessage: mocks.proposalAction,
    showWarningMessage: mocks.showWarning,
    showTextDocument: vi.fn(),
  },
  workspace: { openTextDocument: vi.fn() },
}));
vi.mock("../../src/ui/virtual-docs", () => ({ showDiff: mocks.showDiff, document: mocks.document }));
vi.mock("../../src/ai/openai-compatible", () => ({
  OpenAiCompatibleProvider: class { complete = mocks.complete; },
}));

it.each(["Accept", "Reject"])("handles an AI proposal with %s and publishes only accepted bytes", async (action) => {
  vi.resetAllMocks();
  const remote = await createRemote();
  const raw = await rawClone(remote);
  const file = "profiles/main/files/AGENTS.md";
  await raw.write("profiles/main/profile.json", '{"version":1,"description":"","extends":[]}');
  await raw.write(file, "base\n");
  await raw.commitAll("profile");
  await raw.push();
  const linked = await developer("ai-review", remote);
  await linked.pull();
  const baseline = await linked.baseline();
  await linked.write("AGENTS.md", "mine\n");
  await raw.write(file, "theirs\n");
  const remoteTip = await raw.commitAll("remote edit");
  await raw.push();

  const values = new Map<string, unknown>();
  const ctx = { globalState: {
    get: (key: string) => values.get(key),
    update: async (key: string, val: unknown) => { values.set(key, val); },
  } } as unknown as ExtensionContext;
  const defaults = readSettings({ get: (_name, fallback) => fallback });
  const settings = {
    ...defaults,
    ...linked.settings,
    ai: { ...defaults.ai, enabled: true, baseUrl: "https://ai.example.test/v1", model: "test" },
  };
  const services: Services = {
    storage: linked.storage, settings, ctx, repo: linked.repo, state: linked.state,
    engine: () => linked.engine,
  };
  const ui = new ReviewUi(services, linked.root, linked.project);
  const review = vi.spyOn(ui, "review");
  const engine = new SyncEngine(linked.state, linked.repo, linked.settings, ui, () => false);
  const fake = new FakeAiProvider([JSON.stringify({
    resolution: "combined\n", explanation: "Merged both edits.", needsHuman: false,
  })]);
  mocks.complete.mockImplementation((request: Parameters<typeof fake.complete>[0]) => {
    expect(values.size).toBe(1);
    return fake.complete(request);
  });
  mocks.planAction.mockReturnValueOnce("Apply").mockReturnValue("Cancel");
  mocks.showQuickPick.mockResolvedValueOnce({ choice: "ask-ai" }).mockResolvedValue(undefined);
  mocks.proposalAction.mockResolvedValue(action);
  mocks.showWarning.mockResolvedValue("Allow");

  const result = await engine.sync(linked.project, "sync");
  expect(fake.requests).toHaveLength(1);
  expect(mocks.showDiff).toHaveBeenCalledWith("AGENTS.md", "mine\n", "combined\n", expect.stringMatching(/local.*proposed/i));
  expect(mocks.document).toHaveBeenCalledWith(expect.stringMatching(/\.md$/i), expect.stringContaining("Merged both edits."));
  await raw.pull();
  if (action === "Accept") {
    expect(result.status).toBe("synced");
    expect(await review.mock.results[0].value).toEqual([{
      dest: "AGENTS.md", choice: "merged", mergedContent: Buffer.from("combined\n"),
    }]);
    expect(await linked.read("AGENTS.md")).toBe("combined\n");
    expect(await readFile(join(raw.dir, file), "utf8")).toBe("combined\n");
    expect(ui.acceptedAi).toBe(true);
  } else {
    expect(result.status).toBe("cancelled");
    expect(mocks.showQuickPick).toHaveBeenCalledTimes(2);
    expect(await linked.read("AGENTS.md")).toBe("mine\n");
    expect(await linked.baseline()).toEqual(baseline);
    expect(await raw.head()).toBe(remoteTip);
    expect(await readFile(join(raw.dir, file), "utf8")).toBe("theirs\n");
    expect(ui.acceptedAi).toBe(false);
  }
});
