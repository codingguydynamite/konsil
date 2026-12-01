# Manual verification checklist

Leave boxes open until a person verifies the behavior. Use disposable test data and either two machines or two VS Code profiles with separate user-data directories. Open a separate client repository checkout in each workspace, A and B, so both start with a clean `git status --short`.

Use a shared test remote dedicated to the extension. When both workspaces are on one machine, a local bare repository works. Run `git init --bare --initial-branch=main pacm-review.git` outside both client workspaces and copy its absolute path.

## M1 sync and review

- [ ] Install the same packaged VSIX in A and B. Trust both workspaces. Use the default `exclude` ignore target.
- [ ] In A, open **Private AI Config** with the document-and-lock icon in the Activity Bar. Choose **Connect Repository**, enter the test remote and choose its configuration branch. Create a profile named `checklist` and link A to it. Then connect B to the same remote and branch and link B to `checklist`. Confirm both panels show the selected branch and profile.
- [ ] In A, create the untracked managed file `.codex/checklist.md` with one sentence, such as `Indent with the team default.` Run **Sync** and confirm the file is published to the profile.
- [ ] In B, run **Pull** and apply the plan. Confirm the file matches A. Use **Show Status** and refresh the **Private AI Config** view. Both panels should show the last sync, the test file under **Managed by Private AI Config**, and no pending changes.
- [ ] Edit the same sentence in A and B before either syncs. Change A to `Use tabs for indentation.` and B to `Use four spaces for indentation.` Sync A, then start **Sync** in B and confirm the plan shows a content conflict.
- [ ] In B, open the conflict draft and edit the result. Choose **Use this file**. Sync publishes the accepted result after the last decision. Pull in A and verify that both files match and B's previous file is in the backup.
- [ ] In both client repositories, verify `git status --short` is still empty and `git check-ignore .codex/checklist.md` identifies the managed file as ignored.
- [ ] In B, run **Disconnect Repository** and confirm the workspace files are still present. Reconnect to the same remote, confirm the existing profile link is available, and run **Sync** to verify it resumes from the saved baseline.

## VS Code Chat

- [ ] Repeat an overlapping edit and open Agent mode in B. Use `#planPrivateAiSync` to plan the sync. Confirm the extension asks for permission before sharing the first conflict hunk.
- [ ] Review the agent's decision and confirm the sync batch. Pull in A and verify the result and B's backup.
