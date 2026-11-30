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

Run the full check in an environment that supports local Git transport, symlinks, and loopback HTTP. The repository cleanup passed build and 42 focused tests. The full check reported 86 failures before and after the cleanup. Address the outdated T41 fixtures with approval before removing the unused `ConflictBlock.base` field.

### Verify T41 conflict editing in desktop VS Code

Install VSIX 0.3.5 in a test profile. Open a file with multiple conflicts, select Edit on a
later block, type, and select Back to conflict. Check the same comparison and retained draft.
Return to sync review, reopen the file, resolve the blocks, and publish with Apply and sync.
Typecheck, lint, and 17 focused tests passed. The full check reproduced the 81 environment
failures and five assertions for the previous conflict UI. QUESTIONS.md lists them. Desktop
startup was denied by Windows. Full verification and updated assertions are required for sign-off.

### Verify T40 command overlap and progress in desktop VS Code

Install VSIX 0.3.4 in a test profile. During Sync, repeat Sync, Pull, and Refresh. Check that
the first operation runs alone, extra commands are silent, and Sync works after it finishes.
Check that progress pauses during conflict review and while recovery waits for Recheck. Verify
that Resolve in Sync and the recovery Sync action still work. Typecheck, lint, and 13 focused
tests passed. The full check reproduced 81 existing Windows environment failures and desktop
startup was denied. Run `npm run check` and the desktop test where those fixtures are supported.

### Verify T39 one-click Sync in desktop VS Code

VSIX 0.3.3 runs two-way Sync from the status bar and the Activity Bar. Use two linked
workspaces and a private test repository. Click the status bar at zero pending changes
after publishing an incoming edit, then verify local-only publication, a clean merge,
conflict review and publication, and an unsaved editor. Typecheck, lint, and the focused
tests passed. The new integration tests fetch real Git commits from local bundles and
simulate push by updating a local bare remote from a bundle. Run `npm run check` and the
desktop test in an environment that supports the existing Git transport, symlink, and
loopback fixtures before marking T39 done.

### Verify T38 conflict publication in desktop VS Code

VSIX 0.3.2 adds **Apply and sync** to the review after a conflict resolution is ready and
**Apply to workspace** for Pull. The focused tests pass with a real local Git commit and
simulated transport. The Windows sandbox blocked Git for Windows' local transport shell
and desktop Electron startup. Run `npm run check` in an environment that can run the
existing Git, symlink, and loopback fixtures. On Windows, set `PACM_TEST_VSCODE` to the local
desktop Code.exe and run `npm run test:electron`. The added desktop test checks the workspace,
the private remote, the backup, and the next Sync. Record the results before marking T38 done.

### Earlier release sign-offs

1. **T26 release sign-off.** A person must run the M1 section of
   [docs/CHECKLIST.md](docs/CHECKLIST.md) in two trusted VS Code workspaces and record
   the run before marking T26 done. Include Workspace Trust, Disconnect and reconnect,
   the selected branch in the Activity Bar, and the conflict draft through Apply. The
   previous test record covers version 0.1.0.
2. **T33 platform sign-off.** Run [.github/workflows/ci.yml](.github/workflows/ci.yml)
   in the authorized source repository. Record the source commit and successful hosted
   Windows, Linux, and macOS jobs before marking T33 done.

Update PROGRESS.md and this handoff when the sign-offs are complete.
