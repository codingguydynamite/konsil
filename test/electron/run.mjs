import { access, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { runTests } from "@vscode/test-electron";
import { build } from "esbuild";

const root = fileURLToPath(new URL("../../", import.meta.url));
const executable = process.env.PACM_TEST_VSCODE;
if (!executable) throw new Error("Set PACM_TEST_VSCODE to the path of a local VS Code executable.");
await access(executable);

const testRoot = await mkdtemp(join(tmpdir(), "pacm-electron-"));
const testOut = join(root, ".vscode-test");
await mkdir(testOut, { recursive: true });
const bundleDir = await mkdtemp(join(testOut, "pacm-smoke-"));
try {
  const userData = join(testRoot, "user");
  const settingsDir = join(userData, "User");
  const extensions = join(testRoot, "extensions");
  const workspace = join(testRoot, "workspace");
  await Promise.all([settingsDir, extensions, workspace].map((dir) => mkdir(dir, { recursive: true })));
  await writeFile(join(settingsDir, "settings.json"), JSON.stringify({
    "telemetry.telemetryLevel": "off",
    "workbench.enableExperiments": false,
    "extensions.autoUpdate": false,
    "extensions.autoCheckUpdates": false,
    "update.mode": "none",
    "chat.disableAIFeatures": true,
    "extensions.ignoreRecommendations": true,
  }), { flag: "wx" });

  const smoke = join(bundleDir, "smoke.cjs");
  await build({
    entryPoints: [join(root, "test", "electron", "smoke.ts")],
    outfile: smoke,
    platform: "node",
    format: "cjs",
    external: ["vscode"],
    bundle: true,
  });

  await runTests({
    vscodeExecutablePath: executable,
    extensionDevelopmentPath: root,
    extensionTestsPath: smoke,
    extensionTestsEnv: {
      PACM_TEST_STORAGE: join(settingsDir, "globalStorage", "local.vsc-plugin-ai-konsylium"),
      GIT_CONFIG_COUNT: "0",
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_CONFIG_GLOBAL: join(testRoot, "gitconfig"),
    },
    launchArgs: [
      workspace,
      "--user-data-dir", userData,
      "--extensions-dir", extensions,
      "--disable-extension", "github.copilot-chat",
    ],
  });
} finally {
  await Promise.all([testRoot, bundleDir].map((dir) =>
    rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }),
  ));
}
