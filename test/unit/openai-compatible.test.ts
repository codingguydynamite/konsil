import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { completeJson, parseJsonAnswer } from "../../src/ai/json";
import { OpenAiCompatibleProvider } from "../../src/ai/openai-compatible";
import { FakeAiProvider } from "../helpers/fake-ai";

interface StubResponse {
  status: number;
  body?: unknown;
  headers?: Record<string, string>;
}

interface StubRequest {
  method?: string;
  url?: string;
  headers: IncomingHttpHeaders;
  body: unknown;
}

const servers: Server[] = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections();
  })));
});

async function stub(responses: StubResponse[]) {
  const requests: StubRequest[] = [];
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const body: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      requests.push({ method: request.method, url: request.url, headers: request.headers, body });
      const next = responses[requests.length - 1];
      if (!next) return;
      response.writeHead(next.status, { "Content-Type": "application/json", ...next.headers });
      response.end(JSON.stringify(next.body));
    });
  });
  servers.push(server);
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Expected a loopback TCP address");
  return { baseUrl: "http://127.0.0.1:" + address.port + "/v1/", requests };
}

const request = { system: "Return an object", user: "Merge these local fixtures", maxTokens: 47 };

function answer(text: string, finishReason = "stop"): StubResponse {
  return { status: 200, body: { choices: [{ message: { content: text }, finish_reason: finishReason }] } };
}

function provider(baseUrl: string, key?: string, timeoutSeconds = 5) {
  return new OpenAiCompatibleProvider({
    baseUrl,
    model: "fixture-model",
    temperature: 0.1,
    timeoutSeconds,
  }, async () => key);
}

describe("OpenAI-compatible provider", () => {
  it("sends the configured request and returns the answer", async () => {
    const { baseUrl, requests } = await stub([answer('{"result":"ok"}')]);
    const result = await provider(baseUrl, "fixture-key").complete(request);
    expect(result).toEqual({ text: '{"result":"ok"}', finishReason: "stop" });
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      method: "POST",
      url: "/v1/chat/completions",
      headers: { authorization: "Bearer fixture-key", "content-type": "application/json" },
      body: {
        model: "fixture-model",
        temperature: 0.1,
        messages: [
          { role: "system", content: request.system },
          { role: "user", content: request.user },
        ],
        max_tokens: 47,
        response_format: { type: "json_object" },
      },
    });
  });

  it("retries a 400 once without response_format", async () => {
    const { baseUrl, requests } = await stub([
      { status: 400, body: { error: "unsupported response format" } },
      answer('{"result":"ok"}'),
    ]);
    await expect(provider(baseUrl).complete(request)).resolves.toMatchObject({ finishReason: "stop" });
    expect(requests).toHaveLength(2);
    expect(requests[0].body).toHaveProperty("response_format");
    expect(requests[1].body).not.toHaveProperty("response_format");
    expect(requests[1].body).toHaveProperty("max_tokens", request.maxTokens);
  });

  it("fails after the second 400", async () => {
    const { baseUrl, requests } = await stub([{ status: 400 }, { status: 400 }]);
    await expect(provider(baseUrl).complete(request)).rejects.toThrow("HTTP 400");
    expect(requests).toHaveLength(2);
  });

  it("rejects a truncated answer", async () => {
    const { baseUrl } = await stub([answer('{"result":', "length")]);
    await expect(provider(baseUrl).complete(request)).rejects.toThrow(/finish|truncat/i);
  });

  it("times out a stalled HTTP request", async () => {
    const { baseUrl } = await stub([]);
    await expect(provider(baseUrl, undefined, 0.1).complete(request)).rejects.toThrow(/timed out/i);
  });

  it("does not send Authorization without a stored key", async () => {
    const { baseUrl, requests } = await stub([answer("{}")]);
    await provider(baseUrl).complete(request);
    expect(requests[0].headers.authorization).toBeUndefined();
  });

  it("keeps the key and reflected response content out of errors", async () => {
    const key = "private-test-key";
    const { baseUrl } = await stub([{ status: 401, body: { error: key } }]);
    const result = provider(baseUrl, key).complete(request);
    await expect(result).rejects.toThrow("HTTP 401");
    await expect(result).rejects.not.toThrow(key);
  });

  it("does not follow redirects with the authenticated request", async () => {
    const redirected = await stub([answer("{}")]);
    const { baseUrl } = await stub([{ status: 307, headers: { Location: redirected.baseUrl } }]);
    await expect(provider(baseUrl, "fixture-key").complete(request)).rejects.toThrow();
    expect(redirected.requests).toHaveLength(0);
  });
});

describe("JSON answer helpers", () => {
  const schema = z.object({ result: z.string() });

  it.each([
    'The answer is {"result":"ok"}.',
    "\x60\x60\x60json\n{\"result\":\"ok\"}\n\x60\x60\x60",
  ])("extracts an object from %s", (text) => {
    expect(parseJsonAnswer(text, schema)).toEqual({ result: "ok" });
  });

  it("repairs invalid JSON once using the validation error", async () => {
    const ai = new FakeAiProvider(["{invalid", '{"result":"ok"}']);
    await expect(completeJson(ai, request, schema)).resolves.toEqual({ result: "ok" });
    expect(ai.requests).toHaveLength(2);
    expect(ai.requests[1].user).toContain(request.user);
    expect(ai.requests[1].user).toMatch(/invalid JSON/i);
  });

  it("stops after one invalid repair and does not expose the response in errors", async () => {
    const privateResponse = "private-test-response";
    const ai = new FakeAiProvider(["{}", '{"result":"' + privateResponse + '"}']);
    await expect(completeJson(ai, request, z.object({ result: z.literal("expected") })))
      .rejects.toThrow("schema validation failed");
    expect(ai.requests).toHaveLength(2);
    expect(ai.requests[1].user).not.toContain(privateResponse);
  });
});
