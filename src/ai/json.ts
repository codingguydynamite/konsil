import type { z } from "zod";
import type { AIProvider, AIRequest } from "./provider";

export function parseJsonAnswer<Output>(text: string, schema: z.ZodType<Output>): Output {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end < start) throw new Error("Invalid JSON answer. Expected a JSON object.");

  let value: unknown;
  try {
    value = JSON.parse(text.slice(start, end + 1));
  } catch {
    throw new Error("Invalid JSON answer. The object could not be parsed.");
  }

  const parsed = validateAnswer(schema, value);
  if (parsed.success) return parsed.data;
  const issueCodes = [...new Set(parsed.error.issues.map((issue) => issue.code))];
  throw new Error("JSON answer schema validation failed (" + issueCodes.join(", ") + ").");
}

function validateAnswer<Output>(schema: z.ZodType<Output>, value: unknown) {
  try {
    return schema.safeParse(value);
  } catch {
    throw new Error("JSON answer schema validation failed.");
  }
}

async function completeText(provider: AIProvider, req: AIRequest): Promise<string> {
  const answer = await provider.complete(req);
  if (answer.finishReason !== "stop") throw new Error("The AI completion was truncated or unfinished.");
  return answer.text;
}

export async function completeJson<Output>(
  provider: AIProvider,
  req: AIRequest,
  schema: z.ZodType<Output>,
): Promise<Output> {
  const text = await completeText(provider, req);
  try {
    return parseJsonAnswer(text, schema);
  } catch (error) {
    const reason = error instanceof Error ? error.message : "JSON answer validation failed.";
    const repaired = await completeText(provider, {
      ...req,
      user: req.user + "\n\nThe previous answer failed validation. " + reason +
        " Try once more and return a JSON object matching the requested schema.",
    });
    return parseJsonAnswer(repaired, schema);
  }
}
