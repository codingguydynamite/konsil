import { expect, it } from "vitest";
import { conflictBlockEdit, conflictBlocks, renderConflictDraft } from "../../src/ui/conflict-blocks";
import { validateResolution } from "../../src/core/pending";
import type { ConflictData } from "../../src/core/types";

const conflict: ConflictData = {
  dest: "AGENTS.md", kind: "content",
  segments: [
    { type: "text", text: "unchanged\n\n" },
    { type: "conflict", local: "workspace one\n", base: "base one\n", remote: "profile one\n" },
    { type: "text", text: "context\n" },
    { type: "conflict", local: "", base: "base two\n", remote: "profile two\n" },
    { type: "text", text: "tail without newline" },
  ],
};

it("finds the highlighted blocks and preserves surrounding text and line endings", () => {
  const draft = renderConflictDraft(conflict)!.replaceAll("\n", "\r\n");
  const blocks = conflictBlocks(draft);
  expect(blocks.map(({ line, local, base, remote }) => ({ line, local, base, remote }))).toEqual([
    { line: 2, local: "workspace one\r\n", base: "base one\r\n", remote: "profile one\r\n" },
    { line: 10, local: "", base: "base two\r\n", remote: "profile two\r\n" },
  ]);
  const firstEdit = conflictBlockEdit(blocks[0], "remote");
  const first = draft.slice(0, firstEdit.start) + firstEdit.text + draft.slice(firstEdit.end);
  const secondEdit = conflictBlockEdit(conflictBlocks(first)[0], "local");
  const second = first.slice(0, secondEdit.start) + secondEdit.text + first.slice(secondEdit.end);
  expect(second).toBe("unchanged\r\n\r\nprofile one\r\ncontext\r\ntail without newline");
  expect(conflictBlocks(second)).toEqual([]);
});

it("uses a full draft for text without hunks and skips binary and delete conflicts", () => {
  const full = { ...conflict, segments: undefined, local: Buffer.from("mine"), remote: Buffer.from("theirs") };
  const block = conflictBlocks(renderConflictDraft(full)!)[0];
  expect(block).toMatchObject({ line: 0, local: "mine\n", base: "", remote: "theirs\n" });
  expect(renderConflictDraft({ ...full, kind: "delete-modify" })).toBeUndefined();
  expect(renderConflictDraft({ ...full, local: Buffer.from([0]) })).toBeUndefined();
});

it("rejects incomplete custom markers and invalid JSON before accepting a result", () => {
  const draft = renderConflictDraft(conflict)!;
  expect(() => validateResolution("AGENTS.md", Buffer.from(draft.split("\n").slice(3).join("\n")))).toThrow(/markers/i);
  expect(() => validateResolution("rules.json", Buffer.from("{"))).toThrow(/invalid JSON/i);
  expect(() => validateResolution("rules.json", Buffer.from("{}"))).not.toThrow();
});
