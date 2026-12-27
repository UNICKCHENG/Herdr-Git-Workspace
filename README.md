<h1 align="center">Herdr-Git-Workspace</h1>

<p align="center">A Git sidebar for <a href="https://herdr.dev/">Herdr App</a>. Review changes, commit files, and track pull requests in local and SSH workspaces.</p>

<p align="center">
  <a href="https://github.com/UNICKCHENG/Herdr-Git-Workspace/actions/workflows/ci.yml"><img src="https://github.com/UNICKCHENG/Herdr-Git-Workspace/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="https://github.com/UNICKCHENG/Herdr-Git-Workspace/releases/latest"><img src="https://img.shields.io/github/v/release/UNICKCHENG/Herdr-Git-Workspace" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT License"></a>
</p>

<p align="center">
  <strong>English</strong> · <a href="README.zh-CN.md">简体中文</a>
  <br>
  <a href="#installation">Installation</a> · <a href="#usage">Usage</a> · <a href="#update">Update</a> · <a href="#uninstall">Uninstall</a> · <a href="RECIPE.md">Layout recipe</a> · <a href="CONTRIBUTING.md">Contributing</a>
</p>

## Workspace preview

| Staged changes | Git history |
| :---: | :---: |
| [![Staged diff and commit editor in an SSH workspace](docs/thumbnails/changes.png)](docs/screenshots/changes.png) | [![Commit graph with branch lines and merge points](docs/thumbnails/history.png)](docs/screenshots/history.png) |

| File status | Branch picker |
| :---: | :---: |
| [![File tree with Git status on files and parent folders](docs/thumbnails/files.png)](docs/screenshots/files.png) | [![Local branches, other worktrees and remote branches in the light theme](docs/thumbnails/branches.png)](docs/screenshots/branches.png) |

| Pull requests | Issues |
| :---: | :---: |
| [![Pull requests grouped by project with CI results](docs/thumbnails/pull-requests.png)](docs/screenshots/pull-requests.png) | [![Filtered issues across projects in the light theme](docs/thumbnails/issues.png)](docs/screenshots/issues.png) |

| Commit details | Pull request in a split pane |
| :---: | :---: |
| [![Changed files and numbered diff for one commit](docs/thumbnails/commit.png)](docs/screenshots/commit.png) | [![Pull request description beside the terminal and list](docs/thumbnails/reader.png)](docs/screenshots/reader.png) |

## Installation

Open Herdr App once and make sure Git is installed on the repository host. Review [what the mods can access](INSTALL.md#what-the-mods-can-access), then choose one installation method.

### Herdr CLI

On your desktop, install `herdr`, Git, and Node.js 22+, then run the [CLI installer](INSTALL.md#herdr-cli).

```sh
herdr plugin install UNICKCHENG/Herdr-Git-Workspace
```

This tracks the default branch. To stay on a specific version, [install a release by tag](INSTALL.md#herdr-cli).

### Coding agent

Paste this into your coding agent. If you use a [custom App directory](INSTALL.md#app-directory), replace the default path first.

```text
Read ~/.config/herdr-app/AGENTS.md, then add this mod: https://github.com/UNICKCHENG/Herdr-Git-Workspace
Install the complete Herdr-Git-Workspace layout (herdr-git-workspace) and all four mods. Review RECIPE.md and the code first. Preserve existing files and check each mod before switching layouts.
```

### Manual installation

1. Download the ZIP and checksum from [GitHub Releases](https://github.com/UNICKCHENG/Herdr-Git-Workspace/releases/latest). [Verify and extract the archive](INSTALL.md#install-manually).
2. Copy the four folders inside `mods/` to `~/.config/herdr-app/mods/`.
3. Copy `layouts/herdr-git-workspace.json` to `~/.config/herdr-app/layouts/`.

> [!NOTE]
> On first use, [check the four mods](INSTALL.md#verify-and-activate), then select **Herdr-Git-Workspace** in Settings or run `herdr-app do layout.switch --name herdr-git-workspace` while Herdr App is open.

## Usage

Click a panel at the top right to open it. Click again to close it. Each space remembers its last selection.

| Panel | What you can do |
| --- | --- |
| **Files** | Preview images, Markdown and HTML, manage ports, edit local text, and browse branches and worktrees. Ignored files are dimmed, including in nested repositories. |
| **Changes** | Filter by file name or path, stage files, review the diff, and write or generate a commit message. |
| **Git** | Trace branches and merges, open a commit to inspect its files, pull with fast-forward only, or push. |
| **PR** and **Issues** | Search across projects, open CI checks, and read a description in a split pane. GitLab merge requests appear in **PR**. |

> [!IMPORTANT]
> **Generate** and **Commit staged** use all staged files, including those hidden by the filter. **Stage matches** and **Unstage matches** only affect search results. Press **Esc** to clear the filter.

<details>
<summary>File previews and editing</summary>

- Open PNG, JPEG, WebP, GIF or SVG files locally or over SSH. Use **+**, **−** and **Fit** to zoom. Click a Markdown image to expand it. Relative links resolve from the document’s folder.
- ⌘/Ctrl-click a terminal link to open a file or URL. For SSH loopback links, verify the machine and click **Open**. In **Files → Ports**, use **Stop** on the matching row or under **Browser previews** to end the preview.
- **Files → Ports** lists TCP listeners in the current Git worktree or folder on macOS and Linux. In SSH workspaces, choose **Forward** or enter a remote port. Use the pencil to set a local port and HTTP or HTTPS. Click **Update** to change a live forward. **Stop** leaves the service running.
- If a page keeps loading, click **Check** beside the forward. It tests the website root through the tunnel. A successful response covers only that request. Check whether the application uses a separate API or WebSocket port.
- HTML opens in reader view. For CSS and scripts, use the project’s dev URL or **Browser → Serve & open** with [miniserve installed on the project host](INSTALL.md#what-the-mods-can-access). Only serve a folder you trust. This makes its files and subfolders available over loopback.
- **Preview** renders Markdown. Switch to **Edit** to change local text and use **Save** or <kbd>⌘S</kbd> / <kbd>Ctrl+S</kbd>. A dot marks unsaved changes. Previewing a draft keeps it in memory. Save before switching layouts or quitting.
- Word wrap starts on. Toggle it in the toolbar or press <kbd>Alt+Z</kbd> in the editor. The choice is remembered and does not change the file.
- Click the filename to copy its path or the folder icon to locate a local file. **Open** uses the system default. Use the arrow beside it to choose another app for the saved file. Windows offers its system picker. On Linux, choices depend on the registered desktop apps.
- **Quick preview** uses macOS Quick Look, PowerToys Peek or QuickLook on Windows, or GNOME Sushi on Linux. Format support depends on the viewer. If no previewer is available, use **Open** for SVG, PDF, Office documents and other files.
- SSH files and truncated previews are read-only. If the file changes on disk, save stops and keeps your draft.

</details>

<details>
<summary>Commit messages, SSH and data sharing</summary>

- **Git history** follows the language and format of up to 12 recent non-merge subjects. **Conventional Commits** requests a subject like `fix(ui): keep the commit title visible`. The choice is saved per repository.
- In an SSH workspace, use **Machine** to run Codex, Claude, Pi, or Cursor locally, on the repository host, or on another connected host. Git stays on the repository host. Herdr remembers the machine per host and the model per agent and machine.
- **Generate** sends up to 12,000 JavaScript characters of staged diff to the selected CLI, which may forward them to a model provider. History mode adds style hints and omits the original subjects. Check for sensitive content before generating.
- Click the editor to expand it and review the draft. You confirm the commit separately.

</details>

<details>
<summary>GitHub and GitLab setup</summary>

Sign in with `gh` or `glab`. For self-hosted GitLab, use the hostname in the Git remote. SSH workspaces try the remote CLI first, then an authenticated local CLI.

The panels scan the current repository and nested repositories. Each remote project appears once. Filters apply to loaded items. Choose **Load more** for up to 50 more items per project, or select the project count to diagnose access problems and retry.

</details>

## Update

CLI updates follow the ref you installed. If you pinned a tag, reinstall without `--ref` to follow the default branch. Herdr App reloads the layout and mods automatically.

```sh
herdr plugin update herdr-git-workspace
```

If multiple layouts share a name, select this one with `herdr-app do layout.switch --name herdr-git-workspace`. See [upgrade and rollback](INSTALL.md#upgrade-or-roll-back).

## Uninstall

1. Switch to another layout in Herdr App Settings.
2. Open your App directory (default `~/.config/herdr-app/`) and delete `layouts/herdr-git-workspace.json`.
3. Under `mods/`, delete `herdr-git-workspace-tabs`, `herdr-git-workspace-files`, `herdr-git-workspace-git`, and `herdr-git-workspace-forge`. Keep any folders used by other layouts.
4. **If you installed via the CLI**, run `herdr plugin uninstall herdr-git-workspace`. This command only unregisters the installer.

See [uninstall commands](INSTALL.md#uninstall) for macOS and Linux.

## Contributing

Run `node tests/run.mjs` with Git and Node.js 22+. See [Contributing](CONTRIBUTING.md) for native checks and releases.

## License

Original work is available under the [MIT License](LICENSE). See [credits and upstream licenses](INSTALL.md#credits) for Herdr App, Lucide, and Feather.
