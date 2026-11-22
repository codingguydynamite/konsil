import { z } from "zod";
import type { AIAnswer, AIProvider, AIRequest } from "./provider";

export interface OpenAiCompatibleConfig {
  baseUrl: string;
  model: string;
  temperature: number;
  timeoutSeconds: number;
}

type KeyReader = () => string | undefined | PromiseLike<string | undefined>;

const responseSchema = z.object({
  choices: z.array(z.object({
    message: z.object({ content: z.string() }),
    finish_reason: z.string(),
  })).min(1),
});

function completionEndpoint(baseUrl: string): URL {
  try {
    const endpoint = new URL(baseUrl);
    if ((endpoint.protocol === "http:" || endpoint.protocol === "https:") &&
        !endpoint.username && !endpoint.password) {
      endpoint.pathname = endpoint.pathname.replace(/\/+$/, "") + "/chat/completions";
      endpoint.hash = "";
      return endpoint;
    }
  } catch {
    // URL errors may include the supplied URL.
  }
  throw new Error("Invalid AI endpoint URL.");
}

function transportError(signal: AbortSignal): Error {
  return new Error(signal.aborted ? "The AI request timed out." : "The AI endpoint request failed.");
}

async function send(
  endpoint: URL,
  headers: Record<string, string>,
  body: object,
  signal: AbortSignal,
): Promise<Response> {
  try {
    return await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      redirect: "error",
      signal,
    });
  } catch {
    throw transportError(signal);
  }
}

async function discardBody(response: Response): Promise<void> {
  await response.body?.cancel().catch(() => undefined);
}

async function readAnswer(response: Response, signal: AbortSignal): Promise<AIAnswer> {
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    if (signal.aborted) throw transportError(signal);
    throw new Error("The AI endpoint returned invalid JSON.");
  }
  const parsed = responseSchema.safeParse(body);
  if (!parsed.success) throw new Error("The AI endpoint returned an invalid completion.");

  const choice = parsed.data.choices[0];
  if (choice.finish_reason !== "stop") throw new Error("The AI completion was truncated or unfinished.");
  return { text: choice.message.content, finishReason: choice.finish_reason };
}

export class OpenAiCompatibleProvider implements AIProvider {
  constructor(
    private readonly config: OpenAiCompatibleConfig,
    private readonly getKey: KeyReader,
  ) {}

  async complete(req: AIRequest): Promise<AIAnswer> {
    const endpoint = completionEndpoint(this.config.baseUrl);
    let key: string | undefined;
    try {
      key = await this.getKey();
    } catch {
      throw new Error("Could not read the AI API key.");
    }

    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (key) headers.Authorization = "Bearer " + key;

    const body = {
      model: this.config.model,
      temperature: this.config.temperature,
      messages: [
        { role: "system", content: req.system },
        { role: "user", content: req.user },
      ],
      max_tokens: req.maxTokens,
    };

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.config.timeoutSeconds * 1000);
    try {
      const signal = controller.signal;
      let response = await send(endpoint, headers, { ...body, response_format: { type: "json_object" } }, signal);
      if (response.status === 400) {
        await discardBody(response);
        response = await send(endpoint, headers, body, signal);
      }
      if (!response.ok) {
        await discardBody(response);
        throw new Error("The AI endpoint returned HTTP " + response.status + ".");
      }
      return await readAnswer(response, signal);
    } finally {
      clearTimeout(timer);
    }
  }
}
