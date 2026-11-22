# HANDOFF — copy-paste briefing for the next agent session

This file is the **only** thing the next agent needs. It has two parts:

1. **STANDING RULES** (do not change) — the fixed workflow, commands, and hard rules.
2. **NEXT STEP** (always rewrite when you finish) — the briefing for the agent that comes after you.

## How this file is used

- The user will open a new session and write something like **"do next step"**.
- The agent reads this file, does the task in **NEXT STEP**, and nothing else.
- When `npm run check` passes and PROGRESS.md is updated, the agent **replaces the entire
  NEXT STEP section** with a new briefing for the following task (see the template at the bottom).
- The agent then stops. Do not start the next task.

---

## STANDING RULES (do not change)

You are implementing the VS Code extension **Private AI Config Manager** in TypeScript, at:
`c:\Users\bizka\Desktop\vsc-plugin-ai-konsylium`

Source of truth: `SPEC.md`. Ordered work list: `TASKS.md`. Rules: `AGENTS.md` (read it first).

CRITICAL WORKFLOW:
1. Open `PROGRESS.md`; find the first task NOT marked `done`. Work on that task ONLY.
2. Read the task card in `TASKS.md` AND only the SPEC sections that card lists.
3. Read the existing files the card names before changing them.
4. Write the tests listed in the card FIRST. Then write the code.
5. Run `npm run check`. Fix every error. Repeat until it passes.
6. Update `PROGRESS.md`: set the task to `done`, one line per decision made.
7. **Rewrite the NEXT STEP section below for the following task, then STOP.**

COMMANDS:
- `npm run check` = typecheck + lint + all vitest tests. A task is done only when this passes.
- `npm run build` = esbuild bundle to `dist/extension.js`
- `npm run test` = vitest only
- `npm run package` = build the `.vsix` (only from T26 onward)

HARD RULES (never break):
- Never write a workspace file without a backup of the previous content (SPEC §7.4).
- Git is started with `spawn` + an arg array, never a shell string. Never force-push / `git clean` /
  `git rm --cached`. `git reset --hard` only inside `undoRunCommit` (SPEC §10.5) with its guard.
- Never put file content, URLs with credentials, or API keys in logs or error messages.
- All paths from repo/manifest/state go through `src/core/paths.ts`; use `/` separators internally.
- Files under `src/core`, `src/git`, `src/ai` must NOT import `vscode`. Only `src/ui` and
  `src/extension.ts` may.
- Runtime dep: `zod` only. No `any`, no `@ts-ignore`, no skipped tests (`it.skip`, `it.todo`) in a
  done task. One file stays under 300 lines.
- Do not edit earlier tests to make them pass. If an old test is wrong, say so in `QUESTIONS.md`.

---

## NEXT STEP

### Release sign-off at T26 and T33

T35 added the Activity Bar panel, branch selection, and file groups with reasons.
Windows `npm run check` passed 292 tests and the Electron activation and command
smoke test passed. `npm run package` produced `vsc-plugin-ai-konsylium-0.2.0.vsix`
in the repository root. The VSIX installed in an isolated Windows profile and included
the Activity Bar view and icon. Branch and connection tests used local bare Git
remotes. Packaging warns about missing repository and license metadata.

1. **T26 release sign-off.** A person must run the M1 section of
   [docs/CHECKLIST.md](docs/CHECKLIST.md) in two trusted VS Code workspaces. Record
   the human run before marking the checklist and T26 done. Pay particular attention
   to Workspace Trust, the branch and file groups in the Activity Bar panel, and the
   desktop Disconnect and reconnect flow. The [previous test record](docs/CHECKLIST.md#test-record)
   covers version 0.1.0. The local model setup uses [docs/LOCAL-LLM.md](docs/LOCAL-LLM.md)
   and `qwen2.5:3b-instruct`.
2. **T33 platform sign-off.** Verify GitHub access for the authorized source repository.
   The source checkout now tracks `origin/main`. Run
   [.github/workflows/ci.yml](.github/workflows/ci.yml) on one source revision and
   verify successful hosted jobs on Windows, Linux, and macOS. Record the commit and
   workflow run before marking T33 done. The workflow scopes a synthetic Git identity
   to the test step so the empty-remote integration test can commit on a clean runner.

To reproduce the Electron smoke test in Windows PowerShell, set
`$env:PACM_TEST_VSCODE = Join-Path $env:LOCALAPPDATA 'Programs/Microsoft VS Code/Code.exe'`
or use the actual desktop executable path, then run `npm run test:electron`.
Run `npm run check` after any code fixes and rebuild the VSIX with
`npm run package`.

Update `PROGRESS.md` and this handoff once the sign-offs are complete.
