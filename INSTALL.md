# Install Herdr Git Workspace

This [Herdr App community layout](https://herdr.dev/gallery/) includes one layout file and four JavaScript mods. We tested it with Herdr App 0.1.21 on macOS. Launch the app once to create its built-in components. Install Git on the machine that hosts your repositories.

## Get the layout

Use a checkout of this repository or download `herdr-git-workspace-vX.Y.Z.zip` and its matching `.zip.sha256` file from **Assets** on a GitHub release. Save both files in the same directory. Replace the example version with the one you downloaded, then verify and extract the archive.

```sh
version=v1.2.3
archive="herdr-git-workspace-$version.zip"
shasum -a 256 -c "$archive.sha256" && unzip "$archive"
```

On Linux, you can also verify the archive with `sha256sum -c "$archive.sha256"`. If verification fails, download both files again. Open the extracted directory and look for [RECIPE.md](RECIPE.md), `preview.png`, `layouts/`, and `mods/`.

## What the mods can access

- The mods read project files and run Git and directory scans locally or on connected SSH hosts. Staging, switching branches, committing, and syncing can change repository state.
- The **PR** and **Issues** panels use authenticated `gh` or `glab` sessions to contact your hosting service. Local Git operations work without a hosting account.
- **Generate** passes the first 12,000 JavaScript characters of your staged diff to the agent CLI on the selected machine. **Git history** also includes style hints inferred from recent commit subjects and omits the original subjects. The CLI may send this content to a model provider. Check for sensitive content before using this feature.

## Install with a coding agent

Open the layout directory in your coding agent and give it the following prompt. It follows [Herdr's guide to shared layouts and mods](https://github.com/herdrdev/herdr-app/blob/master/defaults/AGENTS.md#layouts-and-mods-other-people-made).

> Follow AGENTS.md in my Herdr App configuration directory. Read RECIPE.md, the layout file, and all mod sources in this directory. Explain which files, commands, and network services the mods use. Install the git-files layout and its four mods. Preserve built-in components, themes, shortcuts, and personal settings. Skip identical files. If you find different content at any destination, stop before writing and list the conflicts. Run herdr-app check on each mod. Once all four pass, switch to git-files and run herdr-app status.

## Install manually

The default app directory is `~/.config/herdr-app`. If you set `XDG_CONFIG_HOME`, use its `herdr-app` subdirectory. An explicit `HERDR_APP_HOME` takes precedence over both.

Check all five destinations before copying. If any already contain different files, follow the [upgrade instructions](#upgrade-roll-back-or-uninstall) first. Copy these paths into the app directory, keeping their names and directory structure. Leave the recipe, preview image, and documentation in the download directory.

| Path | Purpose |
| --- | --- |
| `layouts/git-files.json` | Terminal and right sidebar layout |
| `mods/sheet-git/` | Tab bar and panel controls |
| `mods/files-git/` | Files, branches, and worktrees |
| `mods/git-panel/` | Staging, commits, history, and sync |
| `mods/forge/` | Pull requests and issues |

The layout appears as **Herdr-Git** in Settings. Its CLI identifier is `git-files`. On macOS or Linux, run the following to switch layouts and check the app status after all four mods pass.

```sh
(
  set -eu
  home="${HERDR_APP_HOME:-${XDG_CONFIG_HOME:-$HOME/.config}/herdr-app}"
  for mod in files-git git-panel forge sheet-git; do
    herdr-app check "$home/mods/$mod"
  done
  herdr-app do layout.switch --name git-files
  herdr-app status
)
```

## Upgrade, roll back, or uninstall

Switch to another layout first. Confirm that the five paths above belong to this package, then move them to a backup directory outside the app directory. Preserve their relative paths. Leave `data/`, `shared.json`, themes, shortcuts, and personal settings in place.

- **Upgrade** by installing the new version. Review your backup for personal changes you want to carry over.
- **Roll back** by moving the new files aside, restoring the backup, and running the checks again.
- **Uninstall** by removing the five paths from the app directory. If you already moved them to the backup, you're done.

## Credits

This layout adapts `main`, `files`, and `sheet-tabs` from [Herdr App 0.1.21](https://github.com/herdrdev/herdr-app/tree/v0.1.21). It adds a stack of Git panels on the right, file status indicators, and branch controls. The layout and mods retain their upstream `cloned_from` metadata. The package includes the [Herdr App license](licenses/Herdr-App.txt) and [Lucide and Feather icon licenses](licenses/Lucide.txt).
