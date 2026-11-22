export interface AIRequest {
  system: string;
  user: string;
  maxTokens: number;
}

export interface AIAnswer {
  text: string;
  finishReason: string;
}

export interface AIProvider {
  complete(req: AIRequest): Promise<AIAnswer>;
}
