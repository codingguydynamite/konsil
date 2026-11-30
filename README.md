# Private AI Config Manager

Sync AI coding-agent instructions and settings through a private Git repository. The extension works in trusted VS Code workspaces and runs alongside the workspace files and Git, including on remote VS Code extension hosts.

## Install and connect

1. Build the extension with `npm ci` and `npm run package`, or obtain the built `.vsix` from your team. In VS Code, run **Extensions: Install from VSIX** and pick the file.
2. Open and trust the project folder. Install Git on the machine or remote host where that folder lives.
3. Select the document-and-lock icon for **Private AI Config** in the Activity Bar, then choose **Connect Repository**. Enter a dedicated private Git repository URL or an absolute path to a local bare repository. Set up Git authentication on the host before connecting.
4. Choose the configuration branch from the list or enter its name. The extension suggests `main` by default. For an empty repository, enter the name of the first branch to initialize.
5. Choose **Create Profile** if you need a new profile. Choose a lowercase profile ID and optionally select shared profiles to inherit from.
6. Choose **Link Project**, select the folder and profile, and select **Sync**.

## Review and sync

- Click the status bar item, even when it shows **0 pending changes**, or select **Sync**. Sync checks the private repository, applies incoming changes and clean merges, and publishes saved local edits. AI setup is optional.
- Additional clicks are ignored while an operation is active. The progress indicator pauses while Sync waits for your decision.
- Sync asks for a decision on conflicts, file deletions, edits to an inherited file, and potential secrets. Save unsaved managed files before syncing.
- **Pull** reviews and applies incoming changes. **Show Status** previews pending changes from the local clone and lets you compare workspace and profile versions.
- The sidebar shows the connected repository, branch, profile, last sync, and file states. Expand **Outside sync** for relevant paths that Git already tracks in the project or that the extension skipped. **Refresh** updates the preview from the local clone.
- The extension backs up existing managed files before replacing or deleting them. An individual file can be skipped during review.
- **Unlink Project** removes the profile link and offers to remove its ignore block. **Disconnect Repository** removes the private clone on that host and keeps the project links and baselines for reconnecting.
- To switch configuration branches or repositories, unlink the projects that use the current source, disconnect, and connect to the new source. Then link each project to its profile.

## Client repository ignore rules

By default, the extension maintains a marked block in the client repository's local `.git/info/exclude`. This keeps managed, untracked paths out of ordinary Git status and staging. Set `privateAiConfig.ignoreTarget` to `gitignore` to opt into an update to the opened folder's `.gitignore`, or to `none` to disable ignore updates.

Git still shows changes to tracked files, and a developer can force-add an ignored file. The extension treats tracked workspace paths as client-owned and skips them. Keep credentials out of the files you sync. Ignore rules govern the client repository, while syncing approved changes publishes them to the separate private repository.

### Bring a file back into sync

Select the file under **Outside sync**. If a configured exclusion applies, open the exclusion settings. For a file tracked by the project repository, **Copy untrack command** gives you a command for your shell to run from the Git root. For example, `git --literal-pathspecs rm --cached -- "path/to/file"` keeps your local copy and stages a removal. Review and commit that change before you select **Recheck**. Collaborators receive the removal when they pull the commit.

The extension can then update the configured ignore block with your confirmation and offer to sync the workspace. If you need to purge old copies from past commits, use **Remove from past commits** for the manual history-rewrite guide. Rotate any exposed credentials before rewriting history.

## Manual and AI conflict resolution

Select a conflict in the Activity Bar or sync review. VS Code opens the draft and a read-only **Your changes ↔ Colleague's changes** diff for the selected block. **Next conflict** and **Previous conflict** appear when there are more blocks to visit.

Choose **Keep your changes**, **Use colleague's changes**, or **Edit**. Use **Back to conflict** to see the same block again with any edits retained in the draft. Choose **Use edited changes** when the block is ready. **Back to sync review** returns to the selected file. A conflict opened from **Show Status** starts in a read-only diff. Choose **Resolve in Sync** to edit it.

Review the draft result and select **Use this file**. The sync review marks the resolution as ready. Select **Apply and sync** to update the workspace and publish approved changes to the private repository. If you opened **Pull**, select **Apply to workspace** and run **Sync** when you want to publish. For binary or delete-versus-edit conflicts, choose a version for the whole file.

Optional AI features use an OpenAI-compatible model. **Ask AI** shows a proposed resolution for supported text conflicts. Review the diff and explanations, then choose **Accept**, **Edit**, or **Reject**. **Analyze Consistency** opens a read-only report with findings grounded in quotes from managed text files. Configure the endpoint and model using the [local model setup guide](docs/LOCAL-LLM.md).

## Check after Git changes

Set `privateAiConfig.sync.afterGitChange` to **review** to fetch the private profile after a commit or any Git operation that advances the same checked-out branch while VS Code is open. A branch switch refreshes the view. Checks wait for conflicting project Git operations to finish and use the linked workspace's own Git repository.

Choose **pull** to also apply clean incoming additions and updates to paths already covered by Git ignore rules. The workspace must have synced before. The extension offers Sync when there are conflicts, deletions, local changes, or unsaved edits. This mode only pulls from the private repository. The default is **off**.

## Manual verification

Use the [manual checklist](docs/CHECKLIST.md) to exercise sync across two workspaces, manual and AI resolutions, consistency analysis, and reconnect behavior.

## Development checks

Use Node.js 24 and run `npm ci`, then `npm run check`.

To run the activation smoke test, set `PACM_TEST_VSCODE` to the absolute path of a local VS Code desktop executable and run `npm run test:electron`. The smoke test launches an isolated VS Code profile.
# konsil
