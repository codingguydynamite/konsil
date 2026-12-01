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

Wait for the next requested task. Version 0.4.1 stops full VS Code Chat sync when a conflict
remains unresolved. Partial sync requires explicit skips and the **Sync remaining changes**
confirmation. The engine reports a pull after verified workspace changes. The current
automated suite is 188 unit tests, run with TypeScript and lint by `npm run check`.
