import type { AIAnswer, AIProvider, AIRequest } from "../../src/ai/provider";

export class FakeAiProvider implements AIProvider {
  readonly requests: AIRequest[] = [];

  constructor(private readonly answers: readonly (string | AIAnswer | Error)[]) {}

  async complete(req: AIRequest): Promise<AIAnswer> {
    const answer = this.answers[this.requests.length];
    this.requests.push({ ...req });
    if (answer === undefined) throw new Error("No scripted AI answer");
    if (answer instanceof Error) throw answer;
    return typeof answer === "string" ? { text: answer, finishReason: "stop" } : answer;
  }
}
