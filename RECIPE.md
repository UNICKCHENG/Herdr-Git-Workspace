# Herdr-Git-Workspace

A collapsible Git sidebar sits beside the active terminal in Herdr App. It follows the current directory across local and SSH projects. Browse files, stage changes, review commits, and track pull requests and issues without switching windows. The preview uses fictional data.

![Herdr-Git-Workspace showing pull requests grouped by project beside the terminal](preview.png)

[Installation and upgrades](INSTALL.md)

## What you see

- Herdr's spaces and agents occupy a 268 px sidebar on the left. The terminal sits in the center under a 46 px tab bar. The top-right controls read **Files**, **Changes**, **Git**, **PR**, and **Issues** in that order. They collapse to icons when space is tight.
- The resizable right sidebar starts at 368 px and ranges from 280 to 900 px. **Files** keeps branches and worktrees at the bottom. New files use the theme's green, modified files use its warning color, and deletions and conflicts use red. Parent directories inherit the highest-priority status. Entries ignored by Git use the dim text color.
- **Changes** lists staged and unstaged files at the top, shows the diff in the middle, and pins the commit editor and generation controls to the bottom. **Git** draws branch lines to the left of commit messages. Commit details show additions, deletions, and a patch for each file.
- **PR** and **Issues** keep the heading, state filters, search, sort, and view controls fixed. Repository headers are 35 px tall and item rows are 62 px tall. Use 13 px titles with the number, author, and available branch names on the second line. Reserve the right edge for CI status, update time, and the copy button.

## How it behaves

- Clicking the selected panel closes the sidebar. Each space remembers its selection. The tab bar shows a spinner for working agents, theme-colored dots for blocked and done agents, and no extra marker for idle agents.
- **Files** searches local branches, upstream names, branches checked out elsewhere, and remote branches. The current branch comes first. Branches in use by another worktree form a separate group. Git protects local changes during branch switches.
- Open files in **Preview**. Render Markdown, remember soft wrap, and preserve the editable buffer when changing modes. Confirm before discarding local edits. Save with the original text as the expected value. Keep SSH files and truncated previews read-only. For local files, offer the default app, a dropdown for other handlers, file location and quick preview when available.
- Open file links in a preview dialog. Resolve terminal links on the source machine in the terminal’s working directory and Markdown links relative to the document. Leave unrelated terminal links to Herdr. Render supported images with GPUI, including relative Markdown images. Allow zoom, fit, expansion and SVG source mode.
- Show HTML in reader view. **Browser** asks for confirmation before serving the folder with miniserve. For SSH loopback links, show the target and machine for confirmation. Reuse a live OpenSSH forward or start one. Open the mapped address in the external browser with the original path, query and fragment. Never fall back to a local path or service on remote failure.
- In **Files → Ports**, discover TCP listeners asynchronously on the project machine while the dialog is open. Filter by working directory under the Git worktree or current folder. Group by port and show process and forward counts. Allow explicit SSH forwarding from a row or a typed port. Reuse the URL preview tunnel. Click the assigned local address to open it in the browser or use the copy icon beside it. Group temporary HTML servers and unmatched link forwards under **Browser previews** on the same machine. Exclude them from project counts. **Stop** ends only the selected preview or tunnel.
- Offer a local port and HTTP/HTTPS selector for new and existing forwards. Keep the old tunnel until the requested replacement binds successfully. Preserve localhost when both loopbacks are bound. **Check** issues a bounded HEAD request to the forwarded root only when clicked. Distinguish that response from SSH process state.
- **Changes** groups staged and unstaged files in collapsible lists. Filter by name or relative path, ignoring case. Bulk staging and unstaging respect the filter. Generation and commits always use the full index. In SSH workspaces, let users run the agent on the repository host, locally, or on another connected host. Never switch hosts automatically. Generating a message leaves the commit for the user to confirm.
- Default to **Git history** and infer style hints from up to 12 non-merge subjects without including their text in the prompt. Offer **Conventional Commits** and remember the choice per repository. Show a spinner and progress while generating. Expand the scrollable, wrapped editor on focus or completion and show the generated subject first.
- In **Git**, open commit details with independent scrolling for the message, file list, and diff. Show floating thumbs without visible tracks. The sync buttons open a confirmation dialog.
- **PR** and **Issues** offer collapsible project groups and a flat list. Search, state, and other filters work together. Hovering highlights a row. Copying a link shows a checkmark for about 1.4 seconds. Clicking the CI badge opens checks. Clicking the title opens the Markdown description. Users can expand it, restore it, or move it to a pane on the right. Esc closes the overlay. A floating scrollbar appears during scrolling.

## Built from

Start with Herdr's `main` layout. Save it as `layouts/herdr-git-workspace.json` with the root title `Herdr-Git-Workspace`. Keep `sheet-side` on the left, mount `herdr-git-workspace-tabs` above the workspace, and retain the active tab and `sheet-pane` in the center. The right-hand `panel` contains a `panel-body` stack.

| Stack node | Mod | Props |
| --- | --- | --- |
| `files` | `herdr-git-workspace-files` | `{"bare":true}` |
| `changes` | `herdr-git-workspace-git` | `{"role":"changes"}` |
| `git` | `herdr-git-workspace-git` | Defaults |
| `prs` | `herdr-git-workspace-forge` | `{"kind":"prs"}` |
| `issues` | `herdr-git-workspace-forge` | `{"kind":"issues"}` |

Use Herdr's `spaces`, `panes`, and `focused` to identify the workspace and host. Use `theme` for colors and `exec` for commands. Switch panels with `layout.select`, display details with `openOverlay`, and move them to the right with `pane.split`. The file tree uses `watchFolder`. The worktree picker uses the built-in `worktree` mod. Tint bundled SVGs and Herdr icons with the current theme.

Run Git, file discovery, and previews on the machine hosting the project. Batch repository discovery with `sh`, `find`, `sed`, and Git. Fall back to a separate `find` or PowerShell scan when needed. List a folder and run `git check-ignore` from it in the same command, only for expanded folders, so nested repositories use their own rules. Use `gh` or `glab` for GraphQL queries. When the user requests a commit message, invoke the selected agent CLI. Read Codex model choices from that machine's model cache.

## Watch out

- Keep mod directory names and layout node IDs stable. Icon paths, commands, and overlays depend on them. Exclude personal state, credentials, and generated Herdr type definitions from packages.
- **Files** shows at most 500 entries per directory and 5,000 in total. **Git** initially loads 60 commits. Limit the staged diff sent for commit message generation to 12,000 JavaScript characters.
- Deduplicate projects by host and remote path. Load 50 items per project per page. Search and sort only loaded items. Hide the CI badge when there are no checks. Show directory access, network, and sign-in errors in the footer with a retry option.
- Give each scroll region an explicit height. Keep the native scroll container separate from the scrollbar and keep headers and footers outside it. Above 60 rows, render the visible rows and a buffer while preserving the full scroll height. Keep each control inside a row independently clickable.

## Done when

1. All four mods pass `herdr-app check`. Switching to the layout reveals all five controls and leaves built-in layouts available.
2. The file tree marks additions, modifications, and conflicts, and dims ignored entries, including those in nested repositories. Unstaging refreshes the diff. Commits contain only staged changes.
3. History details handle initial and merge commits, renames, Chinese filenames, and binary files.
4. Each remote project appears only once across repositories. The CI and copy buttons work independently. Scrolling, expanding a description, and moving it to a pane preserve the selected item.
5. Returning to a space restores its panel selection. Closing the sidebar gives the available width back to the terminal.
