import { createHash } from "node:crypto";
import * as vscode from "vscode";
import { needsConsent, parseAiEndpoint } from "../ai/consent";
import { OpenAiCompatibleProvider } from "../ai/openai-compatible";
import type { AIProvider } from "../ai/provider";
import type { Services } from "./services";

const apiKeyId = "privateAiConfig.ai.apiKey";
const consentId = "privateAiConfig.ai.confirmedEndpoint";

export async function setApiKey(context: Pick<vscode.ExtensionContext, "secrets">): Promise<void> {
  const key = await vscode.window.showInputBox({
    prompt: "Enter the AI API key or leave it empty to clear the saved key",
    password: true,
    ignoreFocusOut: true,
  });
  if (key === undefined) return;
  if (key) {
    await context.secrets.store(apiKeyId, key);
    void vscode.window.showInformationMessage("AI API key saved.");
  } else {
    await context.secrets.delete(apiKeyId);
    void vscode.window.showInformationMessage("AI API key cleared.");
  }
}

export async function getAiProvider(
  { ctx, settings }: Pick<Services, "ctx" | "settings">,
): Promise<AIProvider | undefined> {
  const config = { ...settings.ai };
  if (!config.enabled) {
    void vscode.window.showWarningMessage("Enable AI in Private AI Config settings to continue.");
    return;
  }
  const endpoint = parseAiEndpoint(config.baseUrl);
  if (!endpoint || !config.model.trim()) {
    void vscode.window.showWarningMessage("Configure an AI endpoint and model in Private AI Config settings.");
    return;
  }

  const fingerprint = createHash("sha256").update(config.baseUrl).digest("hex");
  const isAllowed = () => !needsConsent(
    config.baseUrl,
    ctx.globalState.get<string>(consentId) === fingerprint ? config.baseUrl : undefined,
  );
  if (!isAllowed()) {
    const consent = await vscode.window.showWarningMessage(
      "Private AI Config will send file contents to " + endpoint.host + ".",
      { modal: true },
      "Allow",
    );
    if (consent !== "Allow") return;
    await ctx.globalState.update(consentId, fingerprint);
  }

  const provider = new OpenAiCompatibleProvider(config, () => ctx.secrets.get(apiKeyId));
  return {
    complete(request) {
      if (!isAllowed()) return Promise.reject(new Error("AI endpoint consent is required."));
      return provider.complete(request);
    },
  };
}
