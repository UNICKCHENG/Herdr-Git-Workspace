# Herdr Git Workspace

**English** · [简体中文](README.zh-CN.md)

[Installation](INSTALL.md) · [Gallery](docs/GALLERY.md) · [Layout recipe](RECIPE.md) · [Contributing](CONTRIBUTING.md)

Browse files, stage changes, review history, and track pull requests and issues alongside your Herdr App terminal. The right sidebar follows the active terminal's working directory and theme across local and SSH workspaces.

[![Pull requests grouped by project with CI results in the right sidebar](preview.png)](docs/GALLERY.md)

The preview uses fictional data. Select it to see all eight full-window examples.

## Quick start

1. Launch Herdr App once and make sure Git is available on the machine that hosts your repository. We tested this layout with Herdr App 0.1.21 on macOS.
2. Download the versioned ZIP and its SHA-256 checksum from GitHub Releases, or open a checkout of this repository.
3. Follow the [installation guide](INSTALL.md) to install the layout and four mods with a coding agent or by hand. Once the checks pass, select **Herdr-Git** in Settings. The CLI uses `git-files`.

This project follows the [Herdr Gallery](https://herdr.dev/gallery/) `herdr-layout` format. You can install it without a build step or npm packages. Review [what the mods can access](INSTALL.md#what-the-mods-can-access) before installing.

## Using the workspace

Select a panel in the top-right corner to open the sidebar. Select it again to close it. Each space remembers its last selection.

| Component | What you can do | Install path |
| --- | --- | --- |
| Layout | Keep Herdr's sidebar, tabs, and terminal alongside a collapsible stack of Git panels. | `layouts/git-files.json` |
| Tab bar | Switch panels and collapse the sidebar. | `mods/sheet-git/` |
| Files | Follow change indicators up the directory tree, search branches, see upstream names, and open the worktree picker. | `mods/files-git/` |
| Changes and Git | Stage files, review diffs, draft commit messages, commit, explore history, pull, and push. | `mods/git-panel/` |
| PR and Issues | Filter and sort GitHub and GitLab projects, check CI, copy links, and open details in a separate pane. | `mods/forge/` |

### Commit and sync

Filter **Changes** by file name or relative path. Search ignores case. Click a group to collapse it, or clear the search with **Esc** or **×**. **Stage matches** and **Unstage matches** affect only matching files. **Generate** and **Commit staged** always use the entire staging area, including hidden files.

**Changes** commits only staged changes. Write a message yourself or select a machine, agent, and model before choosing **Generate**. Herdr can use Codex, Claude, Pi, and Cursor when it detects them on the selected machine. It remembers your model choice for each machine and agent.

Choose a message style above the editor. **Git history** (default) infers common prefixes, casing, and language from up to 12 recent non-merge subjects. It sends style hints to the agent and keeps the original subjects out of the prompt. Without a clear pattern, it requests a concise subject. **Conventional Commits** skips history and requests a message like `fix(ui): keep the commit title visible`. Herdr remembers the style per repository.

The spinner and status line show generation progress. Click the editor to expand it and scroll through the draft. Use the top-right corner icon to collapse it. Generated drafts open at the subject.

In an SSH workspace, use **Machine** to run the agent on the repository host, **Local**, or another connected SSH host. Herdr remembers this choice per repository host. If the agent is unavailable, choose another machine or enter the message yourself. Git commands always run on the repository host.

**Generate** passes the first 12,000 JavaScript characters of the staged diff to the selected CLI. The CLI may send this content to its model provider. Check the diff for sensitive information first. You still confirm the commit manually. **Pull** only allows fast-forward updates. **Push** runs a regular Git push.

### Pull requests and issues

Sign in with `gh` or `glab` on a machine that can access your projects. For self-hosted GitLab, the login hostname must match the Git remote. SSH workspaces try the remote CLI first, then an authenticated local CLI. GitLab merge requests appear in **PR**.

- The panels scan for repositories under the current directory and include the repository that contains it. Each remote project appears once. Local Git features also work without a hosted remote.
- The default view shows open items and loads up to 50 per project at a time. Search and sorting apply to loaded items. Select **Load more** to fetch another page.
- Use the copy button at the end of a row to copy its link. Select the CI badge to open the checks page or the row to preview the description. You can expand the preview, restore it, or move it to a pane on the right.
- Select the repository count in the footer to inspect scan results, troubleshoot access or connection errors, and retry.

## Development and releases

Run `node tests/run.mjs` with Git and Node.js 22+ for offline tests. See [Contributing](CONTRIBUTING.md) for native checks and [release instructions](CONTRIBUTING.md#releases).

## Credits

This community layout uses Herdr's built-in sidebar, terminal, worktree picker, menus, and icons. See [credits and upstream licenses](INSTALL.md#credits) for details.
