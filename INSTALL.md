# Install Herdr-Git-Workspace

This [Herdr App layout](https://herdr.dev/gallery/) adds a Git sidebar for local and SSH projects. Choose [Herdr CLI](#herdr-cli), a [coding agent](#coding-agent), or [manual installation](#install-manually). All three install the same layout and four mods. For an existing installation, see [upgrade or roll back](#upgrade-or-roll-back).

## App directory

Launch Herdr App once on your desktop. Check that Git is available on the machine hosting your repositories.

Herdr App stores its layouts and mods in `~/.config/herdr-app` by default. If you use this location, no setup is needed.

The macOS and Linux commands below set `app` automatically. If you customized the location, run them in a shell with the same environment as Herdr App. They use `HERDR_APP_HOME` first, then `$XDG_CONFIG_HOME/herdr-app`, then the default.

## What the mods can access

- The mods read project files and run Git and directory scans locally or on connected SSH hosts. Staging, switching branches, committing, and syncing can change repository state.
- **Files** saves local UTF-8 text only if it still matches the original on disk. SSH previews are read-only. For local files, the panel queries installed handlers and preview tools. Opening a file, previewing it externally or revealing it in the file manager requires a click.
- **Image previews** use Herdr’s image loader. Binary reads use `sh`, `head` and `base64` on Unix hosts or PowerShell for Windows drive paths. Each image is limited to 5 MiB. Markdown loads up to 12 relative images. Temporary copies in the App home under `data/herdr-git-workspace-files/` are removed on disposal when possible. A later preview after a restart sweeps leftovers older than 24 hours. Remove that cache manually when uninstalling if needed.
- **Terminal links** use Herdr App’s `link_handlers`. Use a saved SSH Machine. A nested `ssh` command inside a local terminal does not change its origin. Port forwarding needs desktop OpenSSH, a trusted host with noninteractive login, and TCP forwarding enabled. Custom `--via` connections are unsupported. The mod uses the saved SSH target and launches a separate `ssh -L` on local loopback. It binds both `127.0.0.1` and `::1` for localhost when possible, falling back to IPv4 only. Auto can choose a different local port. An explicit local port applies to the current forward and stays fixed. A failed edit keeps the old tunnel.
- **Check** optionally uses local `curl` to send `HEAD /` over the chosen HTTP or HTTPS tunnel with a six-second timeout. It skips proxy settings, redirects, cookies and the original URL’s query string. A response confirms only that request. Check other API and WebSocket ports separately.
- **Files → Ports** uses `sh` and `awk` with Linux `ss`, `readlink` and `/proc`, or `lsof` on macOS and Linux. While the dialog is open and active, it refreshes about every six seconds. It reads listening TCP sockets and process working directories on the project machine and returns matching names, PIDs and endpoints. Discovery sends no network probes. Only visible processes owned by the current user and running inside the worktree or folder qualify. Containers, services launched elsewhere and native Windows projects may require manual forwarding. A forwarded address indicates an active tunnel. Use **Check** to test the website. Only forwards created by this layout are tracked.
- **Browser → Serve & open** optionally uses [miniserve](https://github.com/svenstaro/miniserve) on the project machine. Have it on that machine’s PATH. No install is needed for an existing dev URL. This action serves the saved HTML file’s folder and subfolders on loopback with a random URL prefix, directory listings disabled and symlink following disabled. Keep secrets outside that folder. Use a project dev server for root-relative URLs, dynamic routes and hot reload.
- **Files → Ports → Stop** closes the selected tunnel or temporary HTML server. Find temporary servers and unmatched link forwards under **Browser previews** on the same machine. Closing the layout requests cleanup. If the App crashes or SSH disconnects, check `hc ls` for remaining `hgw-` jobs and stop only the preview jobs you recognize. Only the mod’s own startup output is read for readiness.
- On macOS, Files uses Launch Services, `osascript`, `open` and Quick Look. On Windows, it uses PowerShell to find optional PowerToys Peek or QuickLook, Explorer and the system app picker, plus `wslpath` for WSL. On Linux, it uses XDG and GIO for app associations, FileManager1 for file selection when available, and optionally GNOME Sushi.
- **PR** and **Issues** use authenticated `gh` or `glab` sessions. Local Git operations work without a hosting account.
- **Generate** passes up to 12,000 JavaScript characters of the staged diff to the selected agent CLI. **Git history** also sends style hints derived from recent commit subjects. The CLI may forward this content to a model provider. Review the diff for sensitive information first.

## Herdr CLI

Install the [Herdr plugin CLI](https://herdr.dev/tui/docs/plugins/), Git, and Node.js 22+ on your desktop. Choose one of the following commands.

**Follow the default branch** to get the latest changes when you update.

```sh
herdr plugin install UNICKCHENG/Herdr-Git-Workspace
```

**Pin a release** to stay on a specific version. Replace `<tag>` with the tag shown on [GitHub Releases](https://github.com/UNICKCHENG/Herdr-Git-Workspace/releases). Include the leading `v`, as in `v1.2.3`.

```sh
tag="<tag>"
herdr plugin install UNICKCHENG/Herdr-Git-Workspace --ref "$tag"
```

Review the proposed changes, confirm the installation, then [verify and activate the layout](#verify-and-activate).

## Coding agent

Give your agent the following prompt on the desktop machine. Replace the default path if needed. If you already extracted a release, replace the URL with that directory's path.

```text
Read ~/.config/herdr-app/AGENTS.md, then add this mod: https://github.com/UNICKCHENG/Herdr-Git-Workspace
Install the complete Herdr-Git-Workspace layout (herdr-git-workspace) and all four mods. Review RECIPE.md and the code first. Preserve existing files and check each mod before switching layouts.
```

The [Herdr App guide](https://github.com/herdrdev/herdr-app/blob/master/defaults/AGENTS.md#layouts-and-mods-other-people-made) describes how agents review shared layouts. If your agent renames a component to avoid a conflict, record its actual path for removal.

## Install manually

No Node.js or build step is required. If you already cloned the repository, start at step 3.

1. **Download** the two files under **Assets** on the [latest release](https://github.com/UNICKCHENG/Herdr-Git-Workspace/releases/latest) that start with `herdr-git-workspace-`. Keep the `.zip` and `.zip.sha256` files together with their original names.
2. **Verify and extract** the package. In the download folder, replace `<zip-filename>` with the full name of the ZIP you downloaded (for example, `herdr-git-workspace-v1.2.3.zip`). Run both lines together.

   ```sh
   archive="<zip-filename>"
   shasum -a 256 -c "$archive.sha256" && unzip "$archive"
   ```

   On Linux, you can use `sha256sum -c` in place of `shasum -a 256 -c`.

3. **Copy the files** from the extracted folder or checkout into your [App directory](#app-directory). Keep the paths below and copy the layout last. If any destination already exists, see [Upgrade or roll back](#upgrade-or-roll-back).

| Relative path | Purpose |
| --- | --- |
| `mods/herdr-git-workspace-tabs/` | Tab bar and panel controls |
| `mods/herdr-git-workspace-files/` | Files, branches, and worktrees |
| `mods/herdr-git-workspace-git/` | Staging, commits, history, and sync |
| `mods/herdr-git-workspace-forge/` | Pull requests and issues |
| `layouts/herdr-git-workspace.json` | Layout, copied last |

## Verify and activate

With the App running, check all four mods. After they pass, select **Herdr-Git-Workspace** in Settings or use the layout ID `herdr-git-workspace` as shown below.

```sh
(
  set -eu
  app="${HERDR_APP_HOME:-${XDG_CONFIG_HOME:-$HOME/.config}/herdr-app}"
  for panel in files git forge tabs; do
    herdr-app check "$app/mods/herdr-git-workspace-$panel"
  done
  herdr-app do layout.switch --name herdr-git-workspace
  herdr-app status
)
```

## Uninstall

Switch to another layout in Herdr App Settings. For all installation methods, delete the [layout file and four mod folders](#install-manually) from your [App directory](#app-directory). Leave other layouts, settings, and shared data in place.

These commands delete the contents of all four folders, including local edits. Use them only if all five paths belong exclusively to this installation. If your agent renamed any of them or another layout uses one of the mods, delete only the unshared files and folders manually.

```sh
(
  set -eu
  app="${HERDR_APP_HOME:-${XDG_CONFIG_HOME:-$HOME/.config}/herdr-app}"
  if [ -L "$app/layouts" ] || [ -L "$app/mods" ]; then
    echo "Linked layouts or mods directory. Remove the files manually." >&2
    exit 1
  fi
  rm -f -- "$app/layouts/herdr-git-workspace.json"
  rm -rf -- "$app/mods/herdr-git-workspace-tabs" "$app/mods/herdr-git-workspace-files" \
    "$app/mods/herdr-git-workspace-git" "$app/mods/herdr-git-workspace-forge"
)
```

**If you installed via the CLI**, also run the following command. It unregisters the installer but leaves the App files in place.

```sh
herdr plugin uninstall herdr-git-workspace
```

## Upgrade or roll back

**CLI installs** follow the branch or tag selected at installation. To switch from a pinned tag to the default branch, reinstall without `--ref`. To update, run

```sh
herdr plugin update herdr-git-workspace
```

Herdr App reloads layout and mod changes automatically. The installer checks for conflicts before writing. It only replaces or removes files that match the previous installation's checksums. If it reports a conflict, review the listed files, move any edits you want to keep outside the App directory, then retry.

If multiple layouts share a display name, [verify the mods and switch by ID](#verify-and-activate). Preserve custom edits and files used by other layouts.

**Manual or agent installs** require replacing the existing files. [Uninstall](#uninstall) the current version, install the new one, then [verify and activate](#verify-and-activate) it. To roll back, follow the installation guide in the previous release ZIP.

## Credits

The [MIT License](LICENSE) covers this project's original work. Third-party components retain their original licenses.

This layout adapts `main`, `files`, and `sheet-tabs` from [Herdr App 0.1.21](https://github.com/herdrdev/herdr-app/tree/v0.1.21). It adds a stack of Git panels on the right, file status indicators, and branch controls. The layout and mods retain their upstream `cloned_from` metadata. The package includes the [Herdr App license](licenses/Herdr-App.txt) and [Lucide and Feather icon licenses](licenses/Lucide.txt).
