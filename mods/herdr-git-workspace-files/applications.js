import { exec } from "herdr";

// Ask Launch Services about this specific URL. A file may override the default for its type.
const macApps = `ObjC.import("AppKit");
function run(argv) {
  const workspace = $.NSWorkspace.sharedWorkspace;
  const file = $.NSURL.fileURLWithPath(argv[0]);
  const current = ObjC.unwrap(workspace.URLForApplicationToOpenURL(file).path);
  const result = workspace.URLsForApplicationsToOpenURL(file);
  const apps = [];
  for (let i=0;i<result.count;i++) {
    const url=result.objectAtIndex(i);
    apps.push({path:ObjC.unwrap(url.path),name:ObjC.unwrap($.NSFileManager.defaultManager.displayNameAtPath(url.path))});
  }
  return JSON.stringify({current,apps});
}`;

const macChoose = `on run argv
  try
    set chosenApp to choose application with prompt "Open this file with" as alias
    return POSIX path of chosenApp
  on error number -128
    return ""
  end try
end run`;

// Search registered desktop entries only. Never interpret an entry's Exec line.
const linuxApps = String.raw`
set -f
export LC_ALL=C
mime=$(xdg-mime query filetype "$1") || exit 1
case "$mime" in */*) ;; *) exit 1 ;; esac
default=$(xdg-mime query default "$mime")
[ -n "$XDG_DATA_HOME" ] || XDG_DATA_HOME="$HOME/.local/share"
[ -n "$XDG_DATA_DIRS" ] || XDG_DATA_DIRS="/usr/local/share:/usr/share"
dirs="$XDG_DATA_HOME:$XDG_DATA_DIRS"
{ printf '%s\n' "$default"; gio mime "$mime" | sed -n 's/^[[:space:]]*\([^/[:space:]]*\.desktop\)$/\1/p'; } |
awk 'NF && !seen[$0]++' | while IFS= read -r id; do
  case "$id" in */*) continue ;; *.desktop) ;; *) continue ;; esac
  IFS=:
  for dir in $dirs; do
    case "$dir" in /*) ;; *) continue ;; esac
    file="$dir/applications/$id"
    [ -f "$file" ] || continue
    name=$(sed -n 's/^Name=//p' "$file" | head -n 1)
    flag=0
    if [ "$id" = "$default" ]; then flag=1; fi
    printf '%s\0%s\0%s\0' "$flag" "$file" "$name"
    break
  done
done`;

export async function applications(path, platform) {
  let current, apps = [];
  if (platform === "macos") {
    const result = await exec("/usr/bin/osascript", ["-l", "JavaScript", "-e", macApps, path], { timeout: 5000 });
    if (!result.code) ({current, apps} = JSON.parse(result.stdout));
  } else if (platform === "linux") {
    const result = await exec("sh", ["-c", linuxApps, "open-with", path], { timeout: 5000 });
    const fields = result.stdout.split("\0");
    for (let i=0; i+2<fields.length; i+=3) {
      if (fields[i] === "1") current = fields[i+1];
      apps.push({ path: fields[i+1], name: fields[i+2] });
    }
  }
  const choices = [], seen = new Set();
  let name;
  for (const app of apps) {
    if (!app.name || !app.path?.startsWith("/") || seen.has(app.path)) continue;
    seen.add(app.path);
    const title = app.name.replace(/\.app$/i, "");
    if (app.path === current) name = title;
    else choices.push({ name: title, path: app.path });
  }
  return { name, choices, chooser: platform === "macos" || platform === "windows" };
}

export async function openWith(platform, path, app) {
  let result;
  if (platform === "windows") {
    result = await exec("rundll32.exe", ["shell32.dll,OpenAs_RunDLL", path]);
  } else if (platform === "macos") {
    if (!app) {
      const pick = await exec("/usr/bin/osascript", ["-e", macChoose], { timeout: 600000 });
      if (pick.code) throw Error("Cannot show the application picker.");
      app = pick.stdout.trimEnd();
      if (!app) return;
    }
    result = await exec("/usr/bin/open", ["-a", app, path]);
  } else if (platform === "linux" && app) {
    result = await exec("gio", ["launch", app, path]);
  }
  if (result?.code !== 0) throw Error("The selected app could not open this file.");
}
