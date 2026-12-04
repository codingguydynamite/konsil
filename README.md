# Private AI

**Share your AI coding setup with your team while keeping it out of the client’s Git repository.**

Private AI is a free, open-source VS Code extension that syncs coding instructions, skills, prompts, and settings through a private Git repository. Your files stay in their usual places inside the workspace, so your coding agents can keep using them as before.

I built it for a familiar problem. Your team improves a skill or an `AGENTS.md` file, and everyone should benefit from that work. With Private AI, teammates can pull the latest version, see what changed, and resolve overlapping edits without passing files around by hand. All you need for manual sync is VS Code, Git, and a private repository.

[Install from the VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=codingguydynamite.private-ai) · [Source code on GitHub](https://github.com/codingguydynamite/konsil)

![Private AI sidebar showing a sync conflict and the Connect External Agent action](media/private-ai-sidebar.png)

## Get started

1. **Install Private AI.** In VS Code Extensions, search for `codingguydynamite.private-ai`. Open a trusted workspace and make sure Git is available where the workspace runs.
2. **Create a private Git repository.** You can leave it empty when creating it. Set up Git authentication on the machine or remote host where your VS Code workspace runs. Creating the first branch, creating a profile, and publishing changes require write access.
3. **Connect the repository.** Open **Private AI** in the Activity Bar and choose **Connect Repository**. Enter the Git URL and select a branch. If the repository is empty, choose a name such as `main`. Private AI will create and push the first commit. If your Git author name or email is missing, Private AI asks for the missing details.
4. **Create and link a profile.** A profile is the set of files your team shares for the project. Use **Create Profile** once, then select that profile in **Link Project**. If a teammate already created it, start with **Link Project**.
5. **Review your paths and sync.** Use the sidebar gear icon or VS Code User Settings to review the paths Private AI discovers. Save your changes and select **Sync** to publish them to the shared profile.

To install a downloaded `.vsix`, open the Command Palette and choose **Extensions: Install from VSIX...**.

Each workspace folder links to one profile. Share the profile name, repository URL, and branch with your teammates so they can link their own checkouts. When someone publishes a change with **Sync**, everyone else can fetch it with **Sync** or **Pull**. Anyone with read access to the private repository can read its profiles and Git history.

## Manage files

The sidebar lists files under **Managed by Private AI** and **Outside sync**. Defaults cover paths such as `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `.github/copilot-instructions.md`, `.claude/`, and `.codex/`. To discover an additional folder such as `.agents/skills/`, add it to **Managed Patterns**. Use workspace-relative paths with `/` separators and a trailing `/` for folders.

Use **Exclude Patterns** to skip a path, including a file already in a profile or previously synced. Files tracked by the project repository stay outside sync. Built-in exclusions also skip paths such as `.env` and private key files.

Private AI adds ignore rules to the local Git exclude file (`.git/info/exclude`) by default. Choose `gitignore` to use the workspace’s `.gitignore`, or `none` to manage ignore rules yourself. A manual sync in VS Code asks before updating `.gitignore`.

![Managed Patterns in VS Code User Settings](media/private-ai-vscode.png)

### Move a tracked file into Private AI

1. Under **Outside sync**, choose **Bring Back into Sync**, then **Copy untrack command**.
2. Run the copied command from the project’s Git root. It stages the removal from tracking and keeps your local copy. Review and commit the removal.
3. Select **Recheck** and follow the prompts to confirm the ignore rule and sync the file.

Older Git commits retain their copies. If you need to remove those too, **Open history-rewrite guide** opens GitHub’s instructions for a separate, manual process.

## Sync and resolve conflicts

| Action | What it does |
| --- | --- |
| **Sync** | Fetches incoming changes, merges compatible edits, and pushes eligible saved changes to the private branch. |
| **Pull** | Reviews and applies incoming changes to the workspace. |
| **Show Status** | Previews pending changes using the local private clone. |
| **Auto Sync** | Pulls and publishes eligible changes when VS Code detects a commit change on the current project branch or an upstream change consistent with a push. |

When edits overlap, open **Sync** to compare your changes with your colleague’s. Choose a version or edit the merged draft. Private AI backs up existing workspace files before overwriting or deleting them, subject to the configured backup retention.

If sync stops because the extension's private Git clone has uncommitted changes, choose **Open repository** to inspect them. Choose **Back up and discard** to save those edits and restore the clone to its last commit. The backup is under `backups/_clone/` in the extension's storage directory. It includes working copies of changed files and a separate Git patch for staged changes.

**Auto Sync** is on by default. After the first successful sync, it can pull incoming additions and updates and publish saved local additions and updates in the same run. Changed paths must already be ignored by the project repository. Use **Sync** to review conflicts, merges, deletions, or warnings, and save any open edits to affected files before syncing.

Your private branch has its own Git history. Private AI prefixes its commits with `pai:` when it initializes a repository, creates a profile, or publishes changes. If a change to `AGENTS.md` depends on a feature branch in the project repository, time your private **Sync** for when teammates are ready to use those instructions.

## Sync with an AI agent

Save any open edits before starting. An agent can use the project context to suggest how to merge conflicting instructions.

If a full sync has unresolved conflicts, both VS Code Chat and MCP report `conflicts-pending` and list the affected files. Ask the agent to resolve those files and sync again. To publish the other changes first, ask it to skip the unresolved conflicts and sync the remaining files. A partial sync requires your confirmation.

### VS Code Chat / GitHub Copilot

Open **Agent** mode in VS Code Chat, select a model that supports tools, and pick `#planPrivateAiSync` from the `#` menu. Try this prompt.

> #planPrivateAiSync Resolve conflicts and sync this workspace. Keep compatible edits from both sides and ask me when a decision is ambiguous.

You can also start Chat from the linked folder’s terminal in VS Code 1.102 or later. [VS Code CLI reference](https://code.visualstudio.com/docs/configure/command-line#_start-chat-from-the-command-line)

```sh
code chat --mode agent "#planPrivateAiSync Resolve conflicts and sync this workspace. Ask me if a resolution is ambiguous."
```

When prompted, choose **Allow** to share conflict text with the selected model and its provider. **Allow and always apply full syncs** also approves future eligible full syncs. You can manage both permissions separately in User Settings.

### Claude Code, Codex, and other MCP clients

In a linked workspace, open **Private AI → Actions → Connect External Agent**. Have Node.js on the workspace host’s PATH so the client can start the local stdio MCP server.

- **Connect Claude Code** registers the server for the workspace using the executable bundled with the Claude Code extension, when available, or the `claude` CLI. Restart Claude Code in that project and ask it to resolve conflicts and sync your Private AI profile.
- **Start Codex with Private AI** launches a Codex session with the tools attached. To keep the registration for future sessions, use **Copy Codex MCP configuration** and add the block to `.codex/config.toml` in the trusted project. The copied paths are specific to your machine. Add `.codex/config.toml` to **Exclude Patterns** if you keep the registration there.
- **Copy settings for another MCP client** copies a stdio server configuration for clients that accept it. Use project-local settings for the linked workspace.

The MCP tools `planSync`, `readConflict`, and `applySync` find pending changes, read overlapping text, and submit decisions to the sync engine. Each connection is scoped to one linked workspace. After setup, the server can work on saved files with VS Code closed.

Connecting an external agent authorizes it to read conflict text and run eligible full syncs, including pushes. Your selected model and its provider may receive conflict text. For both VS Code Chat and MCP, deletions, skipped conflicts, warnings, and whole-file conflict choices require separate approval. For MCP, the tool returns a terminal command to review the proposal. Use **Disconnect external agents** to revoke access for the linked workspace.

## Settings

Search for `privateAiConfig` in VS Code User Settings. Each setting below uses that prefix.

| Setting | What it controls |
| --- | --- |
| `repositoryUrl` | Private Git repository to sync with. |
| `defaultBranch` | Branch for profiles and files. Defaults to `main`. |
| `managedPatterns` | Exact file paths and folders to discover in the workspace. |
| `excludePatterns` | Paths to skip, including paths already in a profile. |
| `ignoreTarget` | Where to manage ignore rules. Choose `exclude` (default), `gitignore`, or `none`. |
| `sync.afterGitChange` | Turns Auto Sync on or off. Defaults to `true`. |
| `chat.shareConflictContent` | Allows VS Code Chat’s model and provider to receive conflict hunks. Defaults to `false`. |
| `chat.autoApplySync` | Allows VS Code Chat to apply eligible full syncs without prompting each time. Defaults to `false`. |
| `backupRetention` | Number of backup runs kept per linked project. Defaults to `10`. |
| `sync.maxRetries` | Maximum sync attempts when the private branch moves during a push. Defaults to `3`. |

## Uninstall

Uninstall **Private AI** in VS Code and restart VS Code to complete the removal. Cleanup removes the local private clone, project links, sync history, backups, and MCP runtime. It also removes `privateAiConfig.*` entries from the user settings files of VS Code profiles where Private AI was activated. Extension updates retain this data.

Your workspace files, Git ignore rules, and private remote repository stay in place. External MCP registrations added in Claude Code, Codex, or another client can be removed in that client.

## What’s next?

- Smoother setup and conflict review with fewer interruptions.
- Faster synchronization, especially for larger profiles.
- Easier connections to tools such as Claude Desktop.
- Fewer runtime dependencies, with the goal of removing them entirely.

Private AI is MIT-licensed. If something feels clunky or you have an idea, [open an issue on GitHub](https://github.com/codingguydynamite/konsil/issues).
