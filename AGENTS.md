# AGENTS.md — rules for the implementing model

You are implementing a VS Code extension called **Private AI Config Manager** in TypeScript.
`SPEC.md` is the source of truth for behaviour. `TASKS.md` is the ordered work list.
`HANDOFF.md` holds the copy-paste briefing for the **next** agent session; read it too, and
rewrite its **NEXT STEP** section for the following task when you finish yours.

## How you work (every session)

1. Open `PROGRESS.md`. Find the first task that is not `done`. Work on **that task only**.
2. Read the task card in `TASKS.md` and **only** the `SPEC.md` sections it lists.
3. Read the existing files the task names before changing them.
4. Write the tests listed in the card first. Then write the code.
5. Run `npm run check`. Fix every error. Repeat until it passes.
6. Update `PROGRESS.md`: set the task to `done`, add one line per decision you made.
7. Stop. Do not start the next task.

If the card and the SPEC disagree, or a rule below blocks you, write the question in
`QUESTIONS.md`, set the task to `blocked`, and stop. Do not guess on anything that can lose data.

## Commands

| Command | Meaning |
|---|---|
| `npm run check` | typecheck + lint + all vitest tests. A task is done only when this passes. |
| `npm run build` | esbuild bundle to `dist/extension.js` |
| `npm run test` | vitest only |
| `npm run package` | build the `.vsix` (task T26 onward) |

## Hard rules (never break these)

1. Never write to a workspace file without a backup of the previous content (SPEC §7.4).
2. Never change the baseline before the file writes it describes have been verified.
3. Never run `git push --force`, `git push -f`, `git clean`, or `git rm --cached`.
4. `git reset --hard` is allowed in exactly one place: `undoRunCommit` (SPEC §10.5), with its guard.
5. Never apply AI output to a workspace file without an explicit user decision.
6. Never send file content to a non-loopback AI endpoint without stored consent (SPEC §11.5).
7. Never put file content, URLs with credentials, or API keys in logs or error messages.
8. Every path that comes from the repo, a manifest, or state goes through `paths.ts` (SPEC §13).
9. Git is started with `spawn` and an argument array. Never build a shell string.
10. Tests never use the network. Remotes are local bare repositories. AI is a fake provider.

## Code rules

- Files under `src/core`, `src/git`, `src/ai` must **not** import `vscode`. Only `src/ui` and
  `src/extension.ts` may. ESLint enforces this.
- Use the types in `src/core/types.ts` exactly as written. Do not rename or reshape them.
  If a type is missing a field, add the question to `QUESTIONS.md`.
- Runtime dependencies: `zod` only. Do not add others. Dev dependencies are fixed in T01.
- One file stays under 300 lines. Split helpers out instead of growing a file.
- No `any`. No `// @ts-ignore`. No skipped tests (`it.skip`, `it.todo`) in a task marked done.
- Do not edit tests from earlier tasks to make them pass. If an old test is wrong, say so in
  `QUESTIONS.md`.
- All paths inside state, plans and the repo use `/` separators. Convert at the file-system edge.

## What "done" means

- All tests listed in the task card exist and pass.
- `npm run check` passes with zero errors.
- No scaffolding left as `TODO` for behaviour the card asked for.
- `PROGRESS.md` is updated.

Do not report a feature as complete if you did not run the tests.
