import { randomBytes } from "node:crypto";
import { z } from "zod";
import { assemble, isValidJson } from "../core/merge";
import { validateDestPath } from "../core/paths";
import type { Segment } from "../core/types";
import { completeJson } from "./json";
import { buildHunkPrompt } from "./prompts";
import type { AIProvider } from "./provider";

const hunkSchema = z.object({
  resolution: z.string(),
  explanation: z.string(),
  needsHuman: z.boolean(),
});

export type AiResolution =
  | { ok: true; text: string; notes: { index: number; explanation: string; needsHuman: boolean }[] }
  | { ok: false; reason: string };

function adjacentText(segments: readonly Segment[], index: number, step: -1 | 1): string {
  const chunks: string[] = [];
  for (let offset = index + step; segments[offset]?.type === "text"; offset += step) {
    const segment = segments[offset];
    if (segment.type === "text") chunks.push(segment.text);
  }
  if (step === -1) chunks.reverse();
  return chunks.join("");
}

export async function resolveWithAi(
  provider: AIProvider,
  dest: string,
  segments: readonly Segment[],
  context?: string,
): Promise<AiResolution> {
  try {
    validateDestPath(dest);
  } catch {
    return { ok: false, reason: "The conflict destination is invalid." };
  }

  const resolutions: string[] = [];
  const notes: { index: number; explanation: string; needsHuman: boolean }[] = [];
  for (const [index, segment] of segments.entries()) {
    if (segment.type !== "conflict") continue;
    const prompt = buildHunkPrompt({
      dest,
      local: segment.local,
      base: segment.base,
      remote: segment.remote,
      before: adjacentText(segments, index, -1),
      after: adjacentText(segments, index, 1),
      context,
    }, randomBytes(16).toString("hex"));

    let answer: z.infer<typeof hunkSchema>;
    try {
      answer = await completeJson(provider, prompt, hunkSchema);
    } catch {
      return { ok: false, reason: "The AI did not return a valid hunk resolution." };
    }

    if (/^(?:<{7}|>{7}|\|{7})/m.test(answer.resolution)) {
      return { ok: false, reason: "The AI resolution contains a conflict marker." };
    }
    const maxLength = 3 * (segment.local.length + segment.remote.length) + 200;
    if (answer.resolution.length > maxLength) {
      return { ok: false, reason: "The AI resolution exceeds the hunk length limit." };
    }

    notes.push({ index: resolutions.length, explanation: answer.explanation, needsHuman: answer.needsHuman });
    resolutions.push(answer.resolution);
  }

  const text = assemble([...segments], resolutions);
  if (text === "" &&
      segments.some((segment) => segment.type === "conflict" && segment.local !== "") &&
      segments.some((segment) => segment.type === "conflict" && segment.remote !== "")) {
    return { ok: false, reason: "The proposed file is empty. Both sides contained text." };
  }
  if (dest.toLowerCase().endsWith(".json") && !isValidJson(text)) {
    return { ok: false, reason: "The assembled AI proposal is not valid JSON." };
  }
  return { ok: true, text, notes };
}
