import * as vscode from "vscode";

// Keep the normal extension compatible with the 1.90 API declared in package.json.
// The language model tool API is available on newer hosts.
export interface LanguageModelToolHost {
  lm?: {
    registerTool<T>(name: string, tool: {
      prepareInvocation(): { invocationMessage: string };
      invoke(options: { input: T }, token: vscode.CancellationToken): Promise<object>;
    }): vscode.Disposable;
  };
  LanguageModelToolResult?: new (content: object[]) => object;
  LanguageModelTextPart?: new (text: string) => object;
}

export function languageModelToolHost(): LanguageModelToolHost {
  if (!("lm" in vscode)) return {};
  return vscode as typeof vscode & LanguageModelToolHost;
}
