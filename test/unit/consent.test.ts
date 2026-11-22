import { expect, it } from "vitest";
import { isLocalEndpoint, needsConsent } from "../../src/ai/consent";

it.each([
  "http://localhost:11434/v1",
  "https://127.0.0.1/v1",
  "http://[::1]:8080/v1",
])("exempts the loopback endpoint %s", (endpoint) => {
  expect(isLocalEndpoint(endpoint)).toBe(true);
  expect(needsConsent(endpoint, undefined)).toBe(false);
});

it.each([
  "https://example.test/v1",
  "http://localhost.example.test/v1",
  "http://192.168.0.10/v1",
  "http://127.0.0.2/v1",
])("requires consent for the remote endpoint %s", (endpoint) => {
  expect(isLocalEndpoint(endpoint)).toBe(false);
  expect(needsConsent(endpoint, undefined)).toBe(true);
});

it("only accepts stored consent for the exact base URL", () => {
  const stored = "https://example.test/v1";
  expect(needsConsent(stored, stored)).toBe(false);
  expect(needsConsent("https://example.test/v2", stored)).toBe(true);
  expect(needsConsent("https://example.test/v1/", stored)).toBe(true);
  expect(needsConsent("https://other.example.test/v1", stored)).toBe(true);
});
