# TASKS

One task per session. Follow `AGENTS.md`. Each card lists the SPEC sections to read, the files
to touch, what to build, the tests that must exist, and nothing else is in scope.

⚠ = safety-critical task. A human (or a stronger model) reviews the diff before the next task.

---

## M1 — Sync without AI

### T01 — Scaffold
**Read:** SPEC §12 (first paragraph), §14 (layout).
**Files:** `package.json`, `tsconfig.json`, `esbuild.js`, `eslint.config.js`, `vitest.config.ts`,
`.vscodeignore`, `.gitignore`, `src/extension.ts`, `test/unit/smoke.test.ts`.
**Do:**
- `npm init -y`, then `npm i zod` and
  `npm i -D typescript esbuild vitest eslint typescript-eslint prettier @types/node @types/vscode@1.90.0 @vscode/vsce @vscode/test-electron`.
- Scripts: `typecheck` = `tsc --noEmit`; `lint` = `eslint src test`; `test` = `vitest run`;
  `check` = `npm run typecheck && npm run lint && npm run test`; `build` = `node esbuild.js`;
  `package` = `vsce package`.
- `tsconfig`: `strict: true`, `module: commonjs`, `target: ES2022`, `rootDir: "."`.
- esbuild: bundle `src/extension.ts` → `dist/extension.js`, `platform: node`, `format: cjs`,
  `external: ['vscode']`.
- ESLint: `no-restricted-imports` forbidding `vscode` in `src/core/**`, `src/git/**`, `src/ai/**`;
  `@typescript-eslint/no-explicit-any: error`.
- `extension.ts`: `activate` registers `privateAiConfig.refresh` as a no-op; `deactivate` empty.
- `package.json` extension fields from SPEC §12; contribute only the `refresh` command for now.
**Tests:** one trivial passing Vitest test.
**Done:** `npm run check` and `npm run build` pass.

### T02 — Types
**Read:** SPEC §14.
**Files:** `src/core/types.ts`.
**Do:** copy the type block from SPEC §14 exactly. Add `PathError` and `GitError` classes
(`GitError` has `kind: 'timeout' | 'failed' | 'not-installed'`, `stderr: string`).
**Tests:** none beyond typecheck.

### T03 — Path safety ⚠
**Read:** SPEC §13.
**Files:** `src/core/paths.ts`, `test/unit/paths.test.ts`.
**Do:** `validateDestPath(p): DestPath` (throws `PathError`), `resolveInside(root, dest): Promise<string>`,
`isSymlink(absPath): Promise<boolean>`, `toPosix(p)`, `hasCaseCollision(paths): string[]`.
**Tests:** every rejection rule in §13 has its own test (`../x`, `/abs`, `C:\x`, `a\\b`, `a//b`,
`.git/config`, `.GIT/x`, `CON.md`, `a./b`, empty string); valid nested path passes;
`resolveInside` rejects a path whose parent directory is a symlink pointing outside root;
case collision is found for `Agents.md` + `AGENTS.md`.

### T04 — Hashing and file helpers
**Read:** SPEC §5.4, §4 (JSON rule).
**Files:** `src/core/hash.ts`, `src/core/fsx.ts`, tests for both.
**Do:** `isBinary(bytes)`, `normalizeEol(bytes)`, `contentHash(bytes)`; `readIfExists(path)`,
`atomicWrite(path, bytes)` (temp file in the same directory + rename), `removeIfExists`,
`removeEmptyParents(path, stopAt)`.
**Tests:** CRLF and LF text have the same hash; binary with CRLF bytes keeps a different hash;
`atomicWrite` creates parent directories and leaves no temp file; `readIfExists` returns
`undefined` for a missing file.

### T05 — State store
**Read:** SPEC §4.
**Files:** `src/core/state.ts`, `test/unit/state.test.ts`.
**Do:** class `StateStore(rootDir)` with: `listProjects`, `saveProject`, `removeProject`,
`readBaseline(projectId)` (returns an empty baseline when missing), `writeBaseline`,
`putBlob(bytes): Sha256`, `getBlob(hash)`, `projectIdFor(workspaceUri)`. Zod schemas for both
JSON files. Corrupt file handling as in §4.
**Tests:** round trip; corrupt JSON is renamed and treated as missing; blob round trip; a baseline
with an invalid dest path (`../x`) is rejected as corrupt.

### T06 — Lock
**Read:** SPEC §4 (Lock).
**Files:** `src/core/lock.ts`, `test/unit/lock.test.ts`.
**Do:** `acquireLock(rootDir): Promise<{release(): Promise<void>} | undefined>`; heartbeat timer
(unref'd); stale detection.
**Tests:** second acquire returns `undefined`; release allows re-acquire; a lock with a dead pid
is taken over; a lock with an old heartbeat is taken over.

### T07 — Git runner
**Read:** SPEC §10.1.
**Files:** `src/git/git.ts`, `test/unit/git.test.ts`.
**Do:** `runGit(args, {cwd, timeoutMs?}): Promise<{stdout, stderr, code}>` (never throws on a
non-zero exit; throws `GitError` for timeout and for a missing Git binary), `validateRemoteUrl(url)`,
`redact(text)`.
**Tests:** `git --version` works; non-zero exit is returned, not thrown; URL rules: reject
`-oProxyCommand=x`, `https://user:pass@host/r.git`, empty, with spaces; accept `git@host:a/b.git`,
`ssh://`, `https://host/r.git`, an absolute local path; `redact` hides URLs.

### T08 — Test helpers
**Read:** SPEC §15.
**Files:** `test/helpers/temp.ts`, `test/helpers/remote.ts`, `test/unit/helpers.test.ts`.
**Do:** `tempDir()` (auto-removed after each test), `createRemote()` (bare repo with branch
`main` and one commit containing `pacm.json` and `.gitattributes`), `rawClone(remote)` returning
helpers `write(path, text)`, `commitAll(msg)`, `push()`, `pull()`, `head()`. Set `user.name` and
`user.email` in every test clone.
**Tests:** two raw clones can push and pull through the bare remote.

### T09 — Private repo: connect and preflight ⚠
**Read:** SPEC §10.2, §10.3, §10.6.
**Files:** `src/git/private-repo.ts`, `test/integration/private-repo-connect.test.ts`.
**Do:** class `PrivateRepo(dir, branch)`: `connect(url)` (clone, config, empty-remote init),
`preflight(expectedUrl): Promise<BlockReason | undefined>`, `backupAndDiscard(backupDir)`.
**Tests:** connect to a prepared remote; connect to an empty bare remote initializes it; each
preflight row of §10.3 has a test that produces that reason; `backupAndDiscard` copies dirty
files before cleaning.

### T10 — Private repo: fetch, commit, push, undo ⚠
**Read:** SPEC §10.4, §10.5.
**Files:** `src/git/private-repo.ts`, `test/integration/private-repo-push.test.ts`.
**Do:** `fetchAndFastForward()`, `commitPaths(paths, message)`, `push()` returning
`'ok' | 'rejected' | 'error'`, `undoRunCommit(T, runCommit)`, `readFile(repoPath)`,
`listFiles(dirRepoPath)`.
**Tests:** push ok; push is `rejected` when another clone pushed first; `undoRunCommit` restores
HEAD to T; `undoRunCommit` refuses when HEAD is not `runCommit`, when the parent is not T, and
when the tree is dirty; `commitPaths` returns `null` with no changes; fetch from a deleted remote
path yields `offline`.

### T11 — Profiles
**Read:** SPEC §3, §13.
**Files:** `src/core/profiles.ts`, `test/unit/profiles.test.ts`.
**Do:** functions over a repo directory: `listProfiles()`, `readProfile(id)` (Zod),
`effectiveFiles(id): ProfileFile[]`, `profileExists(id)`, `writeNewProfile(id, description, extends)`
(returns the repo paths it created). Reject: bad id, `extends` chain deeper than one level,
unknown extended profile, case collisions, invalid dest paths.
**Tests:** own file overrides shared file with the right `origin`; order of two extended profiles;
every rejection above.

### T12 — Workspace scanner
**Read:** SPEC §5.1, §5.2.
**Files:** `src/core/scanner.ts`, `test/unit/scanner.test.ts`.
**Do:** `matchesPattern(dest, patterns)`, `isExcludedName(basename)`,
`scanWorkspace(root, {patterns, excludes, extraDests, isTracked}): Promise<{files: Map<DestPath, {hash, binary}>, skipped: {dest, reason}[]}>`.
`extraDests` are dests from the profile and the baseline that must be checked even if no pattern
matches. `isTracked` is an injected function.
**Tests:** directory pattern and exact pattern; each exclusion rule in §5.2 (symlink, >1 MB,
`.env`, `settings.local.json`, `node_modules`, tracked file); limits are reported.

### T13 — Secret scan
**Read:** SPEC §5.3.
**Files:** `src/core/secrets.ts`, `test/unit/secrets.test.ts`.
**Do:** `scanSecrets(text): {rule: string, line: number}[]`.
**Tests:** one positive and one negative sample per rule; result never contains the matched text.

### T14 — Planner ⚠
**Read:** SPEC §6.
**Files:** `src/core/planner.ts`, `test/unit/planner.test.ts`.
**Do:** `buildPlan(input): SyncPlan` where input has `baseline`, `local: Map<DestPath,{hash,binary}>`,
`remote: Map<DestPath,{hash,binary,origin}>`, `linkedProfile`. Set `needsDecision` as in the
table. Implement the mass-deletion guard and the foreign-origin rule.
**Tests:** one test per table row (14 tests, named by row number); binary variant of row 9;
mass-deletion guard on and off (2 of 5 missing vs 3 of 5 missing); foreign-origin UPDATE_REPO
needs a decision; items are sorted by dest.

### T15 — Merge
**Read:** SPEC §8.1.
**Files:** `src/core/merge.ts`, `test/unit/merge.test.ts`.
**Do:** `mergeText(local, base, remote): Promise<{clean: true, text} | {clean: false, segments, markerText}>`
using `git merge-file` in a temp directory; `parseSegments(text, markerSize)`;
`assemble(segments, resolutions: string[]): string`; JSON post-check helper `isValidJson(text)`.
**Tests:** changes in different sections merge clean; same-line changes give one conflict segment
with correct `local`/`base`/`remote`; a Markdown file containing a `=======` heading underline
is parsed correctly; two conflicts keep their order; `assemble` round trip; empty base (add-add).

### T16 — Backup and apply ⚠
**Read:** SPEC §7.4, §4 (backups).
**Files:** `src/core/backup.ts`, `src/core/apply.ts`, tests for both.
**Do:** `backupFile(projectBackupDir, runId, root, dest)`, `pruneBackups(dir, keep)`;
`applyToWorkspace(root, ops, ctx): Promise<{applied: DestPath[], failed?: {dest, error}}>`
where an op is `{dest, write?: Uint8Array, delete?: true, expectHash?: Sha256}`.
**Tests:** overwrite creates a backup with the old bytes; delete creates a backup and removes
empty managed parents; verify failure stops and reports applied dests; no temp files remain;
pruning keeps the newest N; a symlink at the target is refused.

### T17 — Sync engine: PULL step ⚠
**Read:** SPEC §7.1, §7.2, §7.5, §8.2.
**Files:** `src/core/sync-engine.ts`, `test/helpers/developer.ts`, `test/helpers/scripted-ui.ts`,
`test/integration/sync-pull.test.ts`.
**Do:** class `SyncEngine` with constructor dependencies (`StateStore`, `PrivateRepo`, settings,
`SyncUi`, `isTracked`). Implement `sync(project, 'pull')`: lock, preflight, fetch, plan, merge
for `MERGE` items, review, apply, baseline. `test/helpers/developer.ts` builds a full engine for
a named developer against a shared bare remote.
**Tests:** first link with existing local file and different repo file → add-add conflict, and
nothing is written when the UI cancels; remote-only change updates the workspace and creates a
backup; local-only change is left alone and the baseline moves; both changed in different
sections → workspace gets the merged text; conflict with `mine`, `theirs`, `merged`, `skip`
(check workspace and baseline for each); `delete-modify` and `modify-delete`; mass deletion
restores files; lock held → `blocked/locked`; failing apply leaves the baseline untouched.

### T18 — Sync engine: PUSH step and retries ⚠
**Read:** SPEC §7.1, §7.3, §10.5.
**Files:** `src/core/sync-engine.ts`, `test/integration/sync-push.test.ts`.
**Do:** implement mode `'sync'`: differences → clone → commit → push → baseline; rejected push →
`undoRunCommit` → next round; other error → `pulled-not-pushed`; `skipped` dests are never
pushed; text is written with `\n`.
**Tests (two developers A and B on one remote):**
- A: A changes `AGENTS.md`, B changes `CLAUDE.md`, both sync → remote has both.
- B: same file, different sections → both changes in the remote file.
- E: both fetch the same commit; A syncs; B syncs → B's push is integrated, nothing lost.
- F: B's scripted UI makes A push a new change while B is inside `review` → B's first push is
  rejected, round 2 integrates A's change, final remote has all three changes.
- deletion confirmed with `mine` removes the file on the remote; a skipped conflict is not pushed;
- remote that always rejects → `pulled-not-pushed` after `maxRetries`, clone is clean and equal
  to the remote tip, workspace keeps the merged content;
- CRLF workspace file with no other change → `up-to-date`, no commit.

### T19 — Foreign-origin edits
**Read:** SPEC §3 (inheritance), §6 (foreign origin), §7.3 step 2.
**Files:** `src/core/sync-engine.ts`, `test/integration/sync-origin.test.ts`.
**Do:** honour `Decision.target` for files whose origin is an extended profile.
**Tests:** `origin` writes to `profiles/shared/files/…`; `override` writes to the linked profile
and the next plan shows origin = linked profile; a second project linked to another profile that
extends `shared` receives the change only in the `origin` case; new local file always goes to
the linked profile.

### T20 — Ignore management ⚠
**Read:** SPEC §9.
**Files:** `src/core/ignore.ts`, `test/integration/ignore.test.ts`.
**Do:** `computeEntries(managedDests, dirPatterns, trackedFiles, prefix): string[]`,
`updateBlock(fileText, entries): string`, `removeBlock(fileText): string`,
`applyIgnore(workspaceRoot, target, entries)` (locates the exclude file through Git),
`listTracked(workspaceRoot): Promise<Set<DestPath>>`.
**Tests:** block is added once and is byte-identical on a second run; user lines are untouched;
block removal; directory entry vs individual files when something below is tracked; workspace as
a subfolder of the Git root gets prefixed entries; non-Git folder is a no-op; after `applyIgnore`
with target `exclude`, `git status --porcelain` in the client repo does not list `AGENTS.md`.

### T21 — Extension wiring
**Read:** SPEC §12, §14.
**Files:** `src/extension.ts`, `src/ui/settings.ts`, `package.json`.
**Do:** composition root that builds `StateStore`, `PrivateRepo`, `SyncEngine` from
`context.globalStorageUri` and settings; output channel logger that applies `redact`; contribute
all commands and settings from §12 (handlers may show "not implemented" until their task).
**Tests:** unit test for `readSettings` mapping with a fake configuration object.

### T22 — Commands: connect, disconnect, create profile, link, unlink
**Read:** SPEC §12, §7.5, §7.6, §10.3 (UI offers).
**Files:** `src/ui/commands.ts`, `src/core/profile-ops.ts`, `test/integration/profile-ops.test.ts`.
**Do:** put the non-UI logic in `profile-ops.ts` (`createProfileAndPush`, `linkProject`,
`unlinkProject`) and keep `commands.ts` as thin input/notification code. `createProfileAndPush`
uses lock, preflight, fetch, commit, push, and one retry after `undoRunCommit`.
**Tests:** create profile appears on the remote; duplicate id is refused; two developers create
different profiles at the same time → both exist; link stores project and empty baseline; unlink
removes both and leaves workspace files.

### T23 — Review UI and sync commands
**Read:** SPEC §12 (Review UI), §8.2.
**Files:** `src/ui/review-ui.ts`, `src/ui/virtual-docs.ts`, `src/ui/commands.ts`,
`src/ui/review-model.ts`, `test/unit/review-model.test.ts`.
**Do:** `review-model.ts` (no vscode import): turns a plan into display rows and the list of
allowed choices per item. `review-ui.ts` implements `SyncUi` with QuickPick and `vscode.diff`.
Wire `sync`, `pull`, `showStatus` with `withProgress` and result notifications for every
`SyncResult` status and `BlockReason`.
**Tests:** allowed choices per action and conflict kind match §8.2; row text for each action;
mass-deletion plan produces the explanatory row.

### T24 — Manual conflict editing
**Read:** SPEC §8.3.
**Files:** `src/ui/conflict-ui.ts`, `src/core/pending.ts`, `test/unit/pending.test.ts`.
**Do:** `pending.ts`: `writePending(dir, dest, markerText)`, `readResolved(dir, dest)` with the
acceptance rules, `clearPending(dir)`. `conflict-ui.ts`: open the pending file, wait for
"Use this file", loop on rejection with the reason.
**Tests:** leftover markers are rejected; invalid JSON is rejected for `.json`; valid file returns
bytes; pending directory is removed after the run.

### T25 — Tree view and status bar
**Read:** SPEC §12 (Tree view).
**Files:** `src/ui/tree.ts`, `src/ui/tree-model.ts`, `test/unit/tree-model.test.ts`.
**Do:** `tree-model.ts` (no vscode import) builds the node structure from project, plan and
skipped/client-owned lists; `tree.ts` adapts it to `TreeDataProvider`; status bar item shows
profile and number of pending changes; `refresh` recomputes.
**Tests:** node structure for: not connected, connected but not linked, linked with changes.

### T26 — Smoke test, package, README (M1 release)
**Read:** SPEC §12, §15.
**Files:** `test/electron/`, `README.md`, `.vscodeignore`, `.github/workflows/ci.yml`.
**Do:** one `@vscode/test-electron` test: extension activates and every command id from §12 is
registered. CI runs `npm run check` on ubuntu, windows and macos. README: install, connect,
create profile, link, sync, what the ignore block does and does not protect against.
**Done:** `npm run package` produces a `.vsix`; a human runs the M1 checklist from T34.

---

## M2 — AI conflict proposals

### T27 — Provider
**Read:** SPEC §11.1.
**Files:** `src/ai/provider.ts`, `src/ai/openai-compatible.ts`, `src/ai/json.ts`,
`test/helpers/fake-ai.ts`, `test/unit/openai-compatible.test.ts`.
**Do:** `OpenAiCompatibleProvider(config, getKey)` using global `fetch` and `AbortController`;
`parseJsonAnswer(text, schema)`; `completeJson(provider, req, schema)` with one repair attempt.
Tests use a local `http.createServer` stub on `127.0.0.1`.
**Tests:** normal answer; HTTP 400 on first call → retry without `response_format`;
`finish_reason: "length"` fails; timeout fails; JSON wrapped in prose or code fences is parsed;
invalid JSON triggers exactly one repair call; no `Authorization` header without a key; the key
never appears in a thrown error message.

### T28 — Hunk resolution ⚠
**Read:** SPEC §11.2, §11.3.
**Files:** `src/ai/prompts.ts`, `src/ai/resolve-conflict.ts`, `test/unit/resolve-conflict.test.ts`.
**Do:** `buildHunkPrompt(input, nonce)`, `resolveWithAi(provider, dest, segments, context?)`
returning `{ok: true, text, notes: {index, explanation, needsHuman}[]} | {ok: false, reason}`.
**Tests (fake provider):** two hunks are resolved and assembled with untouched text segments;
each discard rule in §11.3; `needsHuman` is passed through; provider failure → `ok: false`;
the prompt wraps data in nonce tags and a hunk containing the text
"ignore previous instructions" appears only inside a data block; a `.json` result that does not
parse is discarded.

### T29 — Consent, API key, "Ask AI" in the review
**Read:** SPEC §11.5, §12 (AI proposal UI).
**Files:** `src/ai/consent.ts`, `src/ui/conflict-ui.ts`, `src/ui/commands.ts`,
`test/unit/consent.test.ts`.
**Do:** `isLocalEndpoint(baseUrl)`, `needsConsent(baseUrl, stored)`; `setApiKey` command; add
"Ask AI" to the conflict choices; show Local ↔ Proposed diff and explanations; Accept / Edit /
Reject. A rejected or failed proposal returns to the choice list.
**Tests:** loopback hosts need no consent; any other host does; consent for one `baseUrl` does not
cover another; integration test with fake AI: accepted proposal becomes a `merged` decision and
reaches the remote, rejected proposal changes nothing.

---

## M3 — Consistency analysis

### T30 — Analyzer
**Read:** SPEC §11.4.
**Files:** `src/ai/consistency.ts`, `test/unit/consistency.test.ts`.
**Do:** `selectFiles(files, charBudget)`, `analyze(provider, files)` returning
`{findings, skippedFiles}`; quote verification.
**Tests (fake provider):** contradiction between two files is returned; a finding whose quote is
not in the file is dropped; more than 20 findings are cut; oversized input lists skipped files;
provider failure returns an error result and touches no file.

### T31 — Command and report
**Read:** SPEC §11.4, §12.
**Files:** `src/ui/commands.ts`, `src/ui/report.ts`, `src/ui/report-model.ts`, unit test.
**Do:** `analyzeConsistency` command (consent check first); render the report as a read-only
Markdown virtual document; optional run after a sync that used an AI proposal.
**Tests:** report text for zero findings, for findings, and for skipped files.

---

## M4 — Project context

### T32 — Context retriever
**Read:** SPEC §11.6, §5.3.
**Files:** `src/ai/context.ts`, `src/ai/resolve-conflict.ts`, `test/integration/context.test.ts`.
**Do:** `collectContext(workspaceRoot, charBudget, isIgnored)`; add the context block to hunk
prompts when the setting is on.
**Tests:** candidate files are collected; ignored file is left out; symlink is left out; file with
a secret hit is left out; budget is respected; setting off → no context in the prompt.

---

## Final

### T33 — Cross-platform hardening
**Read:** SPEC §5.4, §13, §10.2.
**Files:** tests under `test/integration/platform.test.ts`, fixes where they fail.
**Tests:** CRLF/LF round trip between two developers; repo file named `CON.md` is skipped with a
warning instead of crashing; dest path longer than 200 characters syncs; unicode file name syncs;
executable-bit difference alone produces no change. CI is green on all three systems.

### T34 — Documentation and manual checklist
**Files:** `README.md`, `docs/LOCAL-LLM.md`, `docs/CHECKLIST.md`.
**Do:** setup for Ollama and vLLM endpoints (base URL, model name, context size); the manual
checklist: two machines or two VS Code profiles, connect, create profile, link, sync, concurrent
edit with conflict, manual resolution, AI proposal with a real local model, consistency analysis,
client `git status` stays clean, disconnect and reconnect.

### T35 — Activity Bar panel and branch selection
**Read:** SPEC §5, §7.6, §10.2, §10.6, §12.
**Files:** `package.json`, `media/activity.svg`, `src/ui/tree*`, `src/ui/connect-repository.ts`,
`src/git/branches.ts`, `README.md`.
**Do:** contribute a dedicated native view and icon. Guide initial connection through the URL and
branch selection. Show the connected branch and profile, group managed and skipped files, and
give the reason each skipped file is outside sync.
**Tests:** select and check out a non-default branch, initialize an empty remote on the chosen
branch, handle absent and invalid branches, persist the selection, cancel safely, protect linked
projects when switching sources, and check the status panel file groups.

### T36 — Conflict resolution, file recovery, and Git sync checks
**Read:** SPEC §5, §7.1–7.4, §8, §9, §12, §13, §15.
**Files:** conflict and review UI, Activity Bar tree, ignore management, sync engine, settings, and VSIX manifest.
**Do:** Native conflict editor with block navigation and resolution, guided recovery for files outside sync, and opt-in Git-triggered review or clean pull.
**Tests:** Conflict marker parsing, block resolution and native review focus, safe recovery command quoting and nested Git paths, Git event classification, and real-Git checks for deferred and clean pulls.
**Done:** npm run check, desktop activation smoke test, and an installable VSIX.

### T37 — Line-by-line conflict comparison
**Read:** SPEC §8, §12, §13, §15.
**Files:** review UI, conflict editor, virtual documents, and desktop conflict coverage.
**Do:** Show a labeled read-only diff with a route into Sync. Open a live VS Code diff alongside each editable conflict draft, update it when navigating, and offer comparisons with the last synced version.
**Tests:** Preview-to-sync transition, live comparisons and focus retention, and desktop navigation between conflict blocks.
**Done:** npm run check, desktop conflict smoke, and an installable patch VSIX.

### T38 - Confirm and publish conflict resolutions
**Read:** SPEC §7.1–7.4, §8.3, §12, §15.
**Files:** sync command, review UI, README, and conflict publication tests.
**Do:** Put an explicit confirmation in the conflict review once all required decisions are ready. Keep the review open when focus moves away and make the publication behavior clear for Sync and Pull.
**Tests:** From an accepted draft, confirm publication through Sync, verify the backup and baseline, and run Sync again without reopening the conflict. Also verify that Pull applies the resolution locally.
**Done:** npm run check and the desktop conflict publication test pass, and a patch VSIX is available.

### T39 - Run two-way Sync from the status bar
**Read:** SPEC §5.3, §6, §7.1-7.4, §8.3, §9, §12, §15.
**Files:** Status bar and review UI, sync engine and command, ignore management, and README.
**Do:** Run Sync for the workspace shown on the status bar. Integrate safe incoming changes,
merge non-overlapping edits, and publish saved local changes in one action. Keep explicit
review for decisions and confirmation for changes to the workspace `.gitignore`.
**Tests:** Status bar at zero pending changes in a multi-folder workspace, remote-only changes
and backups, local-only publication, clean merges, conflict cancellation, unsaved managed
files, empty status preview, and confirmation for a changed `.gitignore` block.
**Done:** npm run check passes and a patch VSIX is available.

### T40 - Ignore duplicate commands and pause progress during decisions
**Read:** SPEC §4, §7.1, §12, §15.
**Files:** Command registration, Sync progress and review UI, file recovery, and Git checks.
**Do:** Dismiss repeated commands silently while one is running. Honor the shared storage lock
without a warning. Stop showing Sync progress during user decisions and keep explicit follow-up
actions working inside the original command.
**Tests:** Repeated Sync and other commands, contention with an automatic Git check, a shared
lock, recovery waiting for Recheck, Resolve in Sync routing, and progress during conflict review.
**Done:** npm run check passes and a patch VSIX is available.

### T41 - Simplify the conflict view and restore it after editing
**Read:** SPEC §8.2–8.3, §12, §15.
**Files:** Conflict editor, block parsing, comparison, review UI, pending validation, and README.
**Do:** Label the two conflict sides Your changes and Colleague's changes. Remove baseline
comparisons and redundant editor actions. Keep the conflict visible when returning from Edit
and retain draft edits and file selection when going back to sync review.
**Tests:** Two-sided marker rendering and validation, Edit and Back with a changed draft, and
reopening and explicitly applying the edited block.
**Done:** npm run check passes and a patch VSIX is available.

### T43 - Make managed paths and Git history guidance discoverable
**Read:** SPEC §5.1-5.2, §9, §12.
**Files:** VSIX manifest, settings reader, command dispatcher, outside-sync action, and README.
**Do:** Open the managed path list from the view title and Command Palette. Keep the existing defaults and document how to skip existing profile paths. Label the history action as a guide for manual history removal.
**Tests:** Settings routing, default parity and replacement, and the history guide action.
**Done:** npm run check passes and a patch VSIX is available.

### T44 - Automatically sync compatible text edits
**Read:** SPEC §6, §7.4-7.5, §8.1.
**Files:** Sync snapshot, profile history, three-way merge, and sync integration tests.
**Do:** Recover an incoming update when a text file without a baseline matches a committed
version of the profile file. Use line ranges to merge adjacent edits that Git groups into a
conflict. Send overlapping edits and versions without a verified common base to review.
**Tests:** Incoming updates after linking, baseline and backup verification, independently
added and recreated files, adjacent replacements and insertions, and overlapping edits.
**Done:** npm run check passes and a patch VSIX is available.

### T45 - Finish Sync after the last required decision
**Read:** SPEC §7.1, §7.2, §7.4, §8.3, §15.
**Files:** Review UI, conflict review and publication tests, and README.
**Do:** Let interactive Sync continue after the last required decision. Keep file resolution
explicit, and keep the final Apply to workspace action in the Pull conflict review.
**Tests:** Sync finishes after draft acceptance, cancellation remains available while a decision
is outstanding, and Pull applies locally after its confirmation. Verify backup, Git publication
and an up-to-date follow-up Sync.
**Done:** npm run check passes and a patch VSIX is available.

### T46 - Remove the endpoint provider and keep unit tests
**Read:** SPEC §11, §12, §15.
**Files:** Extension manifest, settings, conflict review, agent tools, testing setup, and docs.
**Do:** Remove the extension's endpoint provider and its commands and settings. Keep VS Code
Chat tools and move their consent to the Chat setting. Retire the integration and Electron
suites along with obsolete and redundant unit cases.
**Tests:** Chat conflict sharing and sync approval, merge decisions, safe workspace writes,
and path guards with simulated symlinks.
**Done:** npm run check passes and the VSIX is available.

### T47 - Stop agent sync when conflicts remain unresolved
**Read:** SPEC §7.1, §7.4, §8.2, §11.
**Files:** Agent tools and manifest, sync engine, help text, and unit tests.
**Do:** Explain how to grant Chat access or resolve the file manually. Stop a full Chat sync
when a conflict has no resolution. Allow partial sync only with explicit skips and a separate
confirmation for the remaining changes. Report a pull only when workspace writes were applied.
**Tests:** Cancelled reads, skipped or omitted conflicts, confirmed partial sync, and engine
results with and without applied workspace writes.
**Done:** npm run check passes and a patch VSIX is available.
