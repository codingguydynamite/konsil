import { expect, it } from "vitest";
import type { Action, Choice, ConflictKind, PlanItem } from "../../src/core/types";
import { allowedChoices, choiceLabel, rows } from "../../src/ui/review-model";

const actions: Record<Action, true> = {
  NONE: true,
  ADOPT: true,
  FORGET: true,
  ADD_TO_WORKSPACE: true,
  UPDATE_WORKSPACE: true,
  DELETE_IN_WORKSPACE: true,
  ADD_TO_REPO: true,
  UPDATE_REPO: true,
  DELETE_IN_REPO: true,
  MERGE: true,
  MERGED: true,
  CONFLICT: true,
};

function item(action: Action, conflictKind?: ConflictKind): PlanItem {
  return {
    action,
    conflictKind,
    dest: "AGENTS.md",
    origin: "main",
    needsDecision: true,
    warnings: [],
  };
}

it.each(Object.keys(actions) as Action[])("displays %s", (action) => {
  const file = item(action);
  expect(rows({ items: [file], massDeletion: false })).toEqual([
    { label: action + "  AGENTS.md", description: "", item: file },
  ]);
});

it("shows warnings and a separate explanation when restoring missing workspace files", () => {
  const file = { ...item("ADD_TO_WORKSPACE"), warnings: ["warning"] };
  const [notice, row] = rows({ items: [file], massDeletion: true });
  expect(notice.label).toMatch(/restor.*mass deletion/i);
  expect(notice.item).toBeUndefined();
  expect(row.description).toBe("warning");
});

const conflictChoices: Record<ConflictKind, Choice[]> = {
  content: ["mine", "theirs", "merged", "skip"],
  "add-add": ["mine", "theirs", "merged", "skip"],
  binary: ["mine", "theirs", "skip"],
  "delete-modify": ["mine", "theirs", "skip"],
  "modify-delete": ["mine", "theirs", "skip"],
};

it.each(Object.entries(conflictChoices) as [ConflictKind, Choice[]][])(
  "offers the choices for %s conflicts",
  (kind, choices) => expect(allowedChoices(item("CONFLICT", kind))).toEqual(choices),
);

it("offers publication, merge, and deletion choices when a decision is required", () => {
  for (const action of ["ADD_TO_REPO", "UPDATE_REPO"] as const) {
    expect(allowedChoices(item(action))).toEqual(["mine", "skip"]);
  }
  for (const action of ["DELETE_IN_REPO", "DELETE_IN_WORKSPACE"] as const) {
    expect(allowedChoices(item(action))).toEqual(["mine", "theirs", "skip"]);
  }
  expect(allowedChoices(item("MERGED"))).toEqual(["merged", "mine", "skip"]);
  expect(allowedChoices({ ...item("UPDATE_REPO"), needsDecision: false })).toEqual([]);
});

it("names deletion, restoration, and re-addition explicitly", () => {
  for (const file of [item("DELETE_IN_REPO"), item("CONFLICT", "delete-modify")]) {
    expect(choiceLabel(file, "mine")).toBe("Publish deletion to repository");
    expect(choiceLabel(file, "theirs")).toBe("Restore workspace file from repository");
  }
  for (const file of [item("DELETE_IN_WORKSPACE"), item("CONFLICT", "modify-delete")]) {
    expect(choiceLabel(file, "mine")).toBe("Keep workspace file and re-add it to repository");
    expect(choiceLabel(file, "theirs")).toBe("Delete workspace file");
  }
  expect(choiceLabel(item("UPDATE_REPO"), "mine")).toBe("Publish workspace version");
});
