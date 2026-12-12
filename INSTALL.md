# Install Herdr-Git-Workspace

This [Herdr App layout](https://herdr.dev/gallery/) adds a Git sidebar for local and SSH projects. Choose [Herdr CLI](#herdr-cli), a [coding agent](#coding-agent), or [manual installation](#install-manually). All three install the same layout and four mods. For an existing installation, see [upgrade or roll back](#upgrade-or-roll-back).

## App directory

Launch Herdr App once on your desktop. Check that Git is available on the machine hosting your repositories. We tested the layout with Herdr App 0.1.21 on macOS.

The default App directory is `~/.config/herdr-app`. If set, `HERDR_APP_HOME` takes precedence over `$XDG_CONFIG_HOME/herdr-app` and the default. Use the same directory for the installer and the App. The shell examples below are for macOS and Linux.

## What the mods can access

- The mods read project files and run Git and directory scans locally or on connected SSH hosts. Staging, switching branches, committing, and syncing can change repository state.
- **PR** and **Issues** use authenticated `gh` or `glab` sessions. Local Git operations work without a hosting account.
- **Generate** passes up to 12,000 JavaScript characters of the staged diff to the selected agent CLI. **Git history** also sends style hints derived from recent commit subjects. The CLI may forward this content to a model provider. Review the diff for sensitive information first.

## Herdr CLI

Use the [Herdr plugin CLI](https://herdr.dev/tui/docs/plugins/) with Git and Node.js 22+ on your desktop. We tested this route with `herdr` 0.9.5.

```sh
herdr plugin install UNICKCHENG/Herdr-Git-Workspace
```

Review the preview before confirming. The plugin runs `node scripts/install.mjs --managed` during installation and updates. It skips identical files and records SHA-256 checksums in `mods/sheet-git/.herdr-git-workspace.json` for future updates. It registers no background process or restart action. [Verify and activate](#verify-and-activate) the layout once after installation.

The CLI follows the default branch. To pin this release, append `--ref v0.2.0` to the install command. Updates follow the pinned ref until you reinstall without it.

## Coding agent

Give your agent the following prompt on the desktop machine. Replace the default path if needed. If you already extracted a release, replace the URL with that directory's path.

```text
Read ~/.config/herdr-app/AGENTS.md, then add this mod: https://github.com/UNICKCHENG/Herdr-Git-Workspace
Install the complete Herdr-Git-Workspace layout (git-files) and all four mods. Review RECIPE.md and the code first. Preserve existing files and check each mod before switching layouts.
```

The [Herdr App guide](https://github.com/herdrdev/herdr-app/blob/master/defaults/AGENTS.md#layouts-and-mods-other-people-made) describes how agents review shared layouts. If your agent renames a component to avoid a conflict, record its actual path for removal.

## Install manually

Start from a checkout or download the versioned ZIP and its matching `.zip.sha256` file from [GitHub Releases](https://github.com/UNICKCHENG/Herdr-Git-Workspace/releases). No Node.js or build step is required. For a ZIP, run this in the download directory, replacing the example version as needed.

```sh
version=v0.2.0
archive="herdr-git-workspace-$version.zip"
shasum -a 256 -c "$archive.sha256" && unzip "$archive"
```

On Linux, `sha256sum -c` also works. Stop if verification fails. Open the extracted folder or checkout. Copy these paths into the App directory, keeping their relative paths. If any destination already exists, check what uses it before proceeding. For an existing version, see [Upgrade or roll back](#upgrade-or-roll-back).

| Relative path | Purpose |
| --- | --- |
| `mods/sheet-git/` | Tab bar and panel controls |
| `mods/files-git/` | Files, branches, and worktrees |
| `mods/git-panel/` | Staging, commits, history, and sync |
| `mods/forge/` | Pull requests and issues |
| `layouts/git-files.json` | Layout, copied last |

To copy from the source folder using a shell, run this block. It stops if any destination already exists. You can also copy the five entries above in your file manager.

```sh
(
  set -eu
  app="${HERDR_APP_HOME:-${XDG_CONFIG_HOME:-$HOME/.config}/herdr-app}"
  set -- mods/sheet-git mods/files-git mods/git-panel mods/forge layouts/git-files.json
  for item in "$@"; do
    [ -e "$item" ] || { echo "Missing $item in the source folder"; exit 1; }
    if [ -e "$app/$item" ] || [ -L "$app/$item" ]; then
      echo "Already exists: $app/$item"
      exit 1
    fi
  done
  mkdir -p "$app/mods" "$app/layouts"
  for item in "$@"; do cp -R "$item" "$app/$item"; done
)
```

## Verify and activate

With the App running, check all four mods. After they pass, select **Herdr-Git-Workspace** in Settings or use the layout ID `git-files` as shown below.

```sh
(
  set -eu
  app="${HERDR_APP_HOME:-${XDG_CONFIG_HOME:-$HOME/.config}/herdr-app}"
  for mod in files-git git-panel forge sheet-git; do
    herdr-app check "$app/mods/$mod"
  done
  herdr-app do layout.switch --name git-files
  herdr-app status
)
```

## Uninstall

Switch to another layout in Herdr App Settings. For all installation methods, delete the [layout file and four mod folders](#install-manually) from your [App directory](#app-directory). Leave other layouts, settings, and shared data in place.

Use the commands below if all five paths belong to this installation. If your agent renamed any of them or another layout uses one of the mods, delete only the unshared files and folders manually.

```sh
(
  set -eu
  app="${HERDR_APP_HOME:-${XDG_CONFIG_HOME:-$HOME/.config}/herdr-app}"
  if [ -L "$app/layouts" ] || [ -L "$app/mods" ]; then
    echo "Linked layouts or mods directory. Remove the files manually." >&2
    exit 1
  fi
  rm -f -- "$app/layouts/git-files.json"
  rm -rf -- "$app/mods/sheet-git" "$app/mods/files-git" "$app/mods/git-panel" "$app/mods/forge"
)
```

**If you installed via the CLI**, also run the following command. It unregisters the installer but leaves the App files in place.

```sh
herdr plugin uninstall herdr-git-workspace
```

## Upgrade or roll back

**CLI installs** follow the Git ref selected at installation. To fetch the latest changes, run

```sh
herdr plugin update herdr-git-workspace
```

Herdr App reloads layout and mod changes automatically. The installer checks for conflicts before writing. It only replaces or removes files that match the previous installation's checksums. If it reports a conflict, review the listed files, move any edits you want to keep outside the App directory, then retry.

**Manual or agent installs**, including `v0.1.0`, require replacing the old files. [Uninstall](#uninstall) the current version, install the new one, then [verify and activate](#verify-and-activate) it. To roll back from any installation method, uninstall and [install the previous release manually](#install-manually).

## Credits

The [MIT License](LICENSE) covers this project's original work. Third-party components retain their original licenses.

This layout adapts `main`, `files`, and `sheet-tabs` from [Herdr App 0.1.21](https://github.com/herdrdev/herdr-app/tree/v0.1.21). It adds a stack of Git panels on the right, file status indicators, and branch controls. The layout and mods retain their upstream `cloned_from` metadata. The package includes the [Herdr App license](licenses/Herdr-App.txt) and [Lucide and Feather icon licenses](licenses/Lucide.txt).
