// Only explicit local actions may hand a path to the desktop.
import { exec } from "herdr";
import { openWith } from "./applications.js";

const formats = {
  pdf: "PDF", ppt: "PowerPoint", pptx: "PowerPoint", ppsx: "PowerPoint",
  xls: "Excel", xlsx: "Excel", xlsm: "Excel", doc: "Word", docx: "Word",
  pages: "Pages", numbers: "Numbers", key: "Keynote", rtf: "Rich text",
  odt: "OpenDocument", ods: "OpenDocument", odp: "OpenDocument",
};
export function documentType(ext) {
  if (Object.hasOwn(formats, ext)) return formats[ext];
  if (/^(png|jpe?g|webp|gif|bmp|tiff?|heic|avif|ico|psd|svgz)$/.test(ext)) return "Image";
  if (/^(mp[34]|m4[av]|mov|avi|mkv|webm|wav|flac|aac|ogg)$/.test(ext)) return "Media";
  if (/^(zip|gz|tgz|tar|7z|rar|bz2|xz|dmg|iso)$/.test(ext)) return "Archive";
  return null;
}

// Opening executables or shortcuts may run them instead of displaying them.
export function canOpen(path) {
  return !/\.(exe|msi|com|bat|cmd|ps1|vbs|wsf|scr|lnk|url|desktop|app|command|workflow|scpt|jar|hta|reg|sh|bash|zsh|fish)[. ]*$/i.test(path);
}

const quickLook = { name: "Quick Look", command: "/usr/bin/qlmanage", args: ["-p"] };
const previewers = new Map();

// This probe is static. File paths are passed as individual arguments only
// after the user requests a preview, never interpolated into a shell.
const windowsProbe = String.raw`
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
foreach ($name in 'PowerToys.Peek.UI.exe','QuickLook.exe') {
  $app = Get-Command -Name $name -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($app) { $app.Source; exit 0 }
  foreach ($root in $env:LOCALAPPDATA,$env:ProgramFiles) {
    if (!$root) { continue }
    $dirs = if ($name -eq 'QuickLook.exe') { 'QuickLook','Programs\QuickLook' } else { 'PowerToys\WinUI3Apps','PowerToys','PowerToys\modules\Peek' }
    foreach ($dir in $dirs) {
      $exe = Join-Path $root "$dir\$name"
      if (Test-Path -LiteralPath $exe -PathType Leaf) { $exe; exit 0 }
    }
  }
}
exit 1`;

async function wslPath(path, flag) {
  const result = await exec("wslpath", [flag, path]);
  const converted = result.stdout.replace(/\r?\n$/, "");
  if (result.code || !converted) throw Error("Cannot translate the path between WSL and Windows.");
  return converted;
}

async function discover(platform, wsl) {
  if (platform === "linux") {
    const r = await exec("sh", ["-c", "command -v sushi"], { timeout: 3000 });
    const command = r.stdout.trim();
    if (r.code === 0 && command.startsWith("/")) return { name: "GNOME Sushi", command };
  } else if (platform === "windows") {
    const r = await exec("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", windowsProbe], { timeout: 5000 });
    const exe = r.stdout.trim();
    if (r.code !== 0 || !/^[a-z]:\\[^\r\n]*\\(PowerToys\.Peek\.UI|QuickLook)\.exe$/i.test(exe)) return null;
    return { name: /QuickLook\.exe$/i.test(exe) ? "QuickLook" : "PowerToys Peek",
      command: wsl ? await wslPath(exe, "-u") : exe };
  }
  return null;
}

export function desktopProfile(platform, wsl) {
  const key = platform + ":" + Boolean(wsl);
  const cached = previewers.get(key);
  const preview = platform === "macos" ? quickLook : cached?.until > Date.now() ? cached.tool : undefined;
  return {
    platform, wsl, preview,
    shortcut: platform === "macos" ? "⌘S" : "Ctrl+S",
    folder: platform === "macos" ? "Reveal in Finder" :
      platform === "windows" ? "Show in File Explorer" : "Show in file manager",
    async detect() {
      this.preview = await discover(platform, wsl).catch(() => null);
      previewers.set(key, { tool: this.preview, until: Date.now() + 60000 });
    },
  };
}

async function attempt(program, args) {
  try { return (await exec(program, args)).code === 0; }
  catch { return false; }
}

async function linuxOpen(path, folder) {
  if (folder) {
    // FileManager1 highlights the item when supported. Other desktops can
    // still open the containing directory with their registered handler.
    const uri = "file://" + path.split("/").map(encodeURIComponent).join("/").replaceAll("'", "%27");
    if (await attempt("gdbus", ["call", "--session", "--dest", "org.freedesktop.FileManager1",
      "--object-path", "/org/freedesktop/FileManager1", "--method", "org.freedesktop.FileManager1.ShowItems",
      "['" + uri + "']", ""])) return true;
    path = path.slice(0, path.lastIndexOf("/")) || "/";
  }
  return await attempt("xdg-open", [path]) || await attempt("gio", ["open", path]);
}

export async function desktop(action, path, profile, app) {
  const { platform, wsl, preview } = profile;
  const folder = action === "folder";
  if ((action === "open" || action === "choose") && !canOpen(path)) throw Error("Use the file manager to open this file.");
  if (platform === "windows") {
    if (wsl) path = await wslPath(path, "-w");
    path = path.replaceAll("/", "\\");
  }
  if (action === "choose") return openWith(platform, path, app);
  if (action === "look") {
    if (!preview) throw Error("Quick preview is unavailable.");
    const result = await exec(preview.command, [...(preview.args || []), path], { timeout: 600000 });
    if (result.code !== 0) throw Error(preview.name + " could not preview this file. Try the default app.");
    return;
  }
  if (platform === "windows") {
    const result = await exec("explorer.exe", folder ? ["/select,", path] : [path]);
    // Explorer may return 1 when forwarding to an existing window.
    if (result.code === 0 || (result.code === 1 && !result.stderr)) return;
  } else if (platform === "macos") {
    if (await attempt("/usr/bin/open", folder ? ["-R", path] : [path])) return;
  } else if (platform === "linux" && await linuxOpen(path, folder)) return;
  throw Error(folder ? "Could not open the containing folder." : "No default app could open this file.");
}
