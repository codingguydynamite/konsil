# Private AI Config Manager

Sync AI coding-agent instructions and settings through a private Git repository. The extension works in trusted VS Code workspaces and runs alongside the workspace files and Git, including on remote VS Code extension hosts.

## Install and connect

1. Build the extension with `npm ci` and `npm run package`, or obtain the built `.vsix` from your team. In VS Code, run **Extensions: Install from VSIX** and pick the file.
2. Open and trust the project folder. Install Git on the machine or remote host where that folder lives.
3. Select the document-and-lock icon for **Private AI Config** in the Activity Bar, then choose **Connect Repository**. Enter a dedicated private Git repository URL or an absolute path to a local bare repository. Set up Git authentication on the host before connecting.
4. Choose the configuration branch from the list or enter its name. The extension suggests `main` by default. For an empty repository, enter the name of the first branch to initialize.
5. Choose **Create Profile** if you need a new profile. Choose a lowercase profile ID and optionally select shared profiles to inherit from.
6. Choose **Link Project**, select the folder and profile, and select **Sync** to review the first plan.

## Review and sync

- **Sync** integrates the private profile, then publishes approved local changes. **Pull** integrates the profile into the workspace.
- **Show Status** previews the plan from the local clone. Open a review row to compare workspace and profile versions. Check the choices for deletions, conflicts, or edits to a shared profile before selecting **Apply**.
- The sidebar shows the connected repository, branch, profile, last sync, and file states. Expand **Outside sync** for relevant paths that Git already tracks in the project or that the extension skipped. **Refresh** updates the preview from the local clone.
- The extension backs up existing managed files before replacing or deleting them. An individual file can be skipped during review.
- **Unlink Project** removes the profile link and offers to remove its ignore block. **Disconnect Repository** removes the private clone on that host and keeps the project links and baselines for reconnecting.
- To switch configuration branches or repositories, unlink the projects that use the current source, disconnect, and connect to the new source. Then link each project to its profile.

## Client repository ignore rules

By default, the extension maintains a marked block in the client repository's local `.git/info/exclude`. This keeps managed, untracked paths out of ordinary Git status and staging. Set `privateAiConfig.ignoreTarget` to `gitignore` to opt into an update to the opened folder's `.gitignore`, or to `none` to disable ignore updates.

Git still shows changes to tracked files, and a developer can force-add an ignored file. The extension treats tracked workspace paths as client-owned and skips them. Keep credentials out of the files you sync. Ignore rules govern the client repository, while syncing approved changes publishes them to the separate private repository.

## Manual and AI conflict resolution

Choose **Resolve manually** to open a draft in the editor. Resolve the conflict, save the draft, and select **Use this file**. The sync plan applies the resolution after review.

Optional AI features use an OpenAI-compatible model. **Ask AI** shows a proposed resolution for supported text conflicts. Review the diff and explanations, then choose **Accept**, **Edit**, or **Reject**. **Analyze Consistency** opens a read-only report with findings grounded in quotes from managed text files. Configure the endpoint and model using the [local model setup guide](docs/LOCAL-LLM.md).

## Manual verification

Use the [manual checklist](docs/CHECKLIST.md) to exercise sync across two workspaces, manual and AI resolutions, consistency analysis, and reconnect behavior.

## Development checks

Use Node.js 24 and run `npm ci`, then `npm run check`.

To run the activation smoke test, set `PACM_TEST_VSCODE` to the absolute path of a local VS Code desktop executable and run `npm run test:electron`. The smoke test launches an isolated VS Code profile.
# konsil
