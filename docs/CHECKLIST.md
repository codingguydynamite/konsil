# Manual verification checklist

Leave boxes open until a person verifies the behavior. Use disposable test data and either two machines or two VS Code profiles with separate user-data directories. Open a separate client repository checkout in each workspace, A and B, so both start with a clean `git status --short`.

Use a shared test remote dedicated to the extension. When both workspaces are on one machine, a local bare repository works. Run `git init --bare --initial-branch=main pacm-review.git` outside both client workspaces and copy its absolute path.

## M1 sync and review

- [ ] Install the same packaged VSIX in A and B. Trust both workspaces. Use the default `exclude` ignore target.
- [ ] In A, open **Private AI Config** with the document-and-lock icon in the Activity Bar. Choose **Connect Repository**, enter the test remote and choose its configuration branch. Create a profile named `checklist` and link A to it. Then connect B to the same remote and branch and link B to `checklist`. Confirm both panels show the selected branch and profile.
- [ ] In A, create the untracked managed file `.codex/checklist.md` with one sentence, such as `Indent with the team default.` Run **Sync**, select the file's row to inspect the diff, then apply the plan.
- [ ] In B, run **Pull** and apply the plan. Confirm the file matches A. Use **Show Status** and refresh the **Private AI Config** view. Both panels should show the last sync, the test file under **Managed by Private AI Config**, and no pending changes.
- [ ] Edit the same sentence in A and B before either syncs. Change A to `Use tabs for indentation.` and B to `Use four spaces for indentation.` Sync A, then start **Sync** in B and confirm the plan shows a content conflict.
- [ ] In B, choose **Resolve manually**. Try **Use this file** with markers in the pending draft and verify that the editor offers another attempt. Remove the marker lines, save a resolution, and choose **Use this file** again. Verify the workspace file still contains B's original edit while the plan is open.
- [ ] Apply the plan in B, then pull in A. Verify both contain the resolved text, the private remote contains that revision, and B's previous workspace file is present in the run's backup. Confirm the temporary draft for that run is gone.
- [ ] In both client repositories, verify `git status --short` is still empty and `git check-ignore .codex/checklist.md` identifies the managed file as ignored.
- [ ] In B, run **Disconnect Repository** and confirm the workspace files are still present. Reconnect to the same remote, confirm the existing profile link is available, and run **Sync** to verify it resumes from the saved baseline.

## Local AI proposals and consistency

- [ ] Configure a real local model on the host that runs B's workspace extension. Confirm the server lists the configured model. [Local model setup](LOCAL-LLM.md)
- [ ] Starting from the same version in A and B, edit the same line in both and sync A. Sync B, select the conflict, and choose **Ask AI**. Compare the Local ↔ Proposed diff and the hunk explanations.
- [ ] Choose **Reject** and cancel the plan. Verify B's workspace file and the private remote are unchanged. Run sync again, review a new proposal, then choose **Accept** or **Edit** and apply the plan. Pull in A to verify the approved result arrived.
- [ ] In B, sync two managed text files containing clearly contradictory rules, such as `Use tabs for indentation.` and `Use four spaces for indentation.` Run **Private AI Config: Analyze Consistency**. Verify the report is read-only, the finding quotes occur in the named files, and the source files are unchanged.
- [ ] Enable `privateAiConfig.ai.analyzeAfterSync` and repeat an accepted AI conflict resolution. Confirm the report opens after the sync. Check that an ordinary sync without an AI proposal leaves the report closed.
- [ ] Run `git status --short` again in both client repositories and confirm the managed test files stayed out of client Git status.

## Test record

Record the date, operating systems, VS Code and Git versions, extension package version, and local model identifier alongside the checked items. Run `npm run check` and the Electron activation smoke test separately. Their results do not complete the hands-on checks above.

### 2026-11-22 agent verification

- Windows 11 Pro build 26200, VS Code 1.147.0 x64, Git 2.47.0.windows.2, Node.js 24.21.0, and VSIX 0.1.0. Both test profiles used separate user-data and extension directories, the default `exclude` target, and a disposable local bare remote.
- The packaged extension passed connect, create, link, Sync and Pull, the review diff, Show Status and Explorer refresh, and manual conflict resolution. The pending editor rejected conflict markers, Apply preserved the previous workspace bytes in a backup, and the pending draft was removed. Both client repositories stayed clean and `git check-ignore -v` pointed to `.git/info/exclude`.
- Workspace Trust was disabled for the isolated launches. The packaged Disconnect, reconnect, and Sync handlers passed with real Git and stubbed VS Code dialogs. The workspace file, profile link, baseline, and remote revision were preserved. The human M1 run, including Workspace Trust and the desktop Disconnect dialog, is pending.
- Ollama 0.40.17 served `qwen2.5:3b-instruct` on loopback with cloud access disabled. VS Code displayed the proposal diff and hunk explanation. Reject and Cancel preserved the workspace and remote. Accept preserved both until Apply, and Pull brought the approved revision to A.
- Analyze Consistency opened a read-only report. Each quoted excerpt matched its named source file, and the source bytes and remote revision stayed unchanged.
- With `analyzeAfterSync` enabled, an accepted and edited AI resolution opened a fresh report after sync. The model dropped one compatible edit and reversed the sides in its explanation. The reviewer restored the edit before choosing Apply. An ordinary sync left the report closed and made zero model requests. Both clients ended clean, with identical managed files in A, B, and the remote.
- `npm run check` passed 283 tests across 37 files on Windows and on Ubuntu 24.04.1 WSL2 with Git 2.43.0 and Node.js 24.21.0. The Windows Electron activation and command smoke test passed. `npm run package` produced the VSIX. Hosted Windows, Linux, and macOS checks await an authorized source repository.
