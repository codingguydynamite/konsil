import { expect, it, vi } from "vitest";
import { ConflictComparison } from "../../src/ui/conflict-comparison";
import type { ConflictBlock } from "../../src/ui/conflict-blocks";

const mocks = vi.hoisted(() => ({
  create: vi.fn((name: string) => name), update: vi.fn(), release: vi.fn(),
  close: vi.fn(), command: vi.fn(), tabs: [] as unknown[],
}));
vi.mock("../../src/ui/virtual-docs", () => ({
  document: mocks.create, updateDocument: mocks.update, releaseDocument: mocks.release,
}));
vi.mock("vscode", () => ({
  TabInputTextDiff: class { constructor(readonly original: string, readonly modified: string) {} },
  ViewColumn: { Beside: -2 },
  commands: { executeCommand: mocks.command },
  window: {
    tabGroups: {
      get all() { return [{ tabs: mocks.tabs }]; },
      close: mocks.close,
    },
  },
}));

it("updates the same focused block comparison as you navigate the draft", async () => {
  const { TabInputTextDiff } = await import("vscode");
  const comparison = new ConflictComparison("AGENTS.md");
  const block = (value: string): ConflictBlock => ({
    line: 1, start: 10, end: 40, local: "local " + value, base: "base " + value, remote: "profile " + value,
  });
  await comparison.show(block("one"));
  const [, left, right, title, options] = mocks.command.mock.calls[0];
  expect(title).toMatch(/Workspace ↔ Private profile/);
  expect(options).toMatchObject({ preserveFocus: true, viewColumn: -2, preview: false });
  // In the mock, document URIs are just their names.
  const tab = { input: Reflect.construct(TabInputTextDiff, [left, right]) };
  mocks.tabs.push(tab);
  expect(comparison.contains(right)).toBe(true);

  await comparison.show(block("two"));
  expect(mocks.command).toHaveBeenCalledOnce();
  expect(mocks.update.mock.calls).toEqual([[left, "local two"], [right, "profile two"]]);

  await comparison.close();
  expect(mocks.close).toHaveBeenCalledWith([tab], true);
  expect(mocks.release.mock.calls).toEqual([[left], [right]]);
});
