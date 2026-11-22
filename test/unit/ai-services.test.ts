import { beforeEach, expect, it, vi } from "vitest";
import type { ExtensionContext } from "vscode";
import { getAiProvider, setApiKey } from "../../src/ui/ai-services";
import type { Settings } from "../../src/ui/settings";

const mocks = vi.hoisted(() => ({
  warning: vi.fn(),
  information: vi.fn(),
  input: vi.fn(),
  complete: vi.fn(),
}));

vi.mock("vscode", () => ({
  window: {
    showWarningMessage: mocks.warning,
    showInformationMessage: mocks.information,
    showInputBox: mocks.input,
  },
}));
vi.mock("../../src/ai/openai-compatible", () => ({
  OpenAiCompatibleProvider: class { complete = mocks.complete; },
}));

function fixture(baseUrl = "https://example.test/v1") {
  const values = new Map<string, unknown>();
  const globalState = {
    get: (name: string) => values.get(name),
    update: vi.fn(async (name: string, value: unknown) => { values.set(name, value); }),
  };
  const secrets = { store: vi.fn(), delete: vi.fn(), get: vi.fn() };
  const ctx = { globalState, secrets } as unknown as ExtensionContext;
  const settings = { ai: { enabled: true, baseUrl, model: "test" } } as Settings;
  return { values, globalState, secrets, ctx, settings };
}

beforeEach(() => vi.resetAllMocks());

it("waits for stored remote consent before starting any completion", async () => {
  const services = fixture();
  const { globalState, values } = services;
  mocks.warning.mockResolvedValueOnce(undefined).mockResolvedValueOnce("Allow");
  await expect(getAiProvider(services)).resolves.toBeUndefined();
  expect(globalState.update).not.toHaveBeenCalled();
  expect(mocks.complete).not.toHaveBeenCalled();

  mocks.complete.mockImplementation(async () => {
    expect(values.size).toBe(1);
    return { text: "fake response", finishReason: "stop" };
  });
  const provider = await getAiProvider(services);
  await expect(provider?.complete({ system: "", user: "test file", maxTokens: 10 })).resolves.toMatchObject({
    text: "fake response",
  });
  expect(mocks.warning).toHaveBeenLastCalledWith(expect.stringMatching(/contents.*example\.test/i), { modal: true }, "Allow");
  expect(globalState.update).toHaveBeenCalledOnce();
  await expect(getAiProvider(services)).resolves.toBeDefined();
  expect(mocks.warning).toHaveBeenCalledTimes(2);
});

it("uses the loopback endpoint without writing consent", async () => {
  const services = fixture("http://[::1]:4321/v1");
  await expect(getAiProvider(services)).resolves.toBeDefined();
  expect(mocks.warning).not.toHaveBeenCalled();
  expect(services.globalState.update).not.toHaveBeenCalled();
});

it("stores or clears the API key in SecretStorage and preserves it on cancellation", async () => {
  const { ctx, secrets } = fixture();
  mocks.input.mockResolvedValueOnce("test-secret").mockResolvedValueOnce(undefined).mockResolvedValueOnce("");
  await setApiKey(ctx);
  await setApiKey(ctx);
  expect(secrets.store).toHaveBeenCalledWith(expect.any(String), "test-secret");
  expect(secrets.store).toHaveBeenCalledOnce();
  expect(secrets.delete).not.toHaveBeenCalled();
  await setApiKey(ctx);
  expect(secrets.delete).toHaveBeenCalledWith(secrets.store.mock.calls[0][0]);
  expect(mocks.input).toHaveBeenCalledWith(expect.objectContaining({ password: true }));
});
