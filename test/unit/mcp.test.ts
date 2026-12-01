import { expect, it, vi } from "vitest";
import { dispatch } from "../../src/mcp/protocol";
import { needsApproval } from "../../src/agent/tools";
import type { PlanItem } from "../../src/core/types";

it("advertises only the three workspace-scoped sync tools", async () => {
  const invoke = vi.fn();
  const reply = await dispatch({ jsonrpc: "2.0", id: 1, method: "tools/list" }, invoke);
  expect(reply).toMatchObject({
    result: { tools: ["planSync", "readConflict", "applySync"].map((name) => ({ name })) },
  });
  expect(invoke).not.toHaveBeenCalled();
});

it("rejects tool-supplied approval flags before invoking apply", async () => {
  const invoke = vi.fn();
  const reply = await dispatch(
    {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: {
        name: "applySync",
        arguments: { planId: "a".repeat(64), decisions: [], approved: true },
      },
    },
    invoke,
  );
  expect(reply).toHaveProperty("error");
  expect(invoke).not.toHaveBeenCalled();
});

it("requires individual approval for deletions, skips and shared-profile writes", () => {
  const item: PlanItem = {
    dest: "a.md",
    action: "CONFLICT",
    origin: "team",
    warnings: [],
    needsDecision: true,
  };
  const merged = { dest: item.dest, choice: "merged" as const };
  expect(needsApproval({ massDeletion: false, items: [item] }, [merged])).toBe(false);
  for (const decision of [
    { ...merged, target: "origin" as const },
    { ...merged, choice: "skip" as const },
  ]) {
    expect(needsApproval({ massDeletion: false, items: [item] }, [decision])).toBe(true);
  }
  expect(needsApproval({ massDeletion: false, items: [{ ...item, action: "DELETE_IN_REPO" }] }, [])).toBe(
    true,
  );
});
