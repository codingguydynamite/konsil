import { describe, it, expect } from "vitest";

// Trivial sanity test that the Vitest runner works. Real tests land with each task.
describe("smoke", () => {
  it("runs and asserts", () => {
    expect(1 + 1).toBe(2);
  });
});
