// Every entry point supplies the origin explicitly. Never resolve a remote
// path against the desktop's working directory or the newly focused pane.
import { openOverlay } from "herdr";

const mod = "herdr-git-workspace-files";
export const folderOf = file => file.slice(0, Math.max(file.lastIndexOf("/"), file.lastIndexOf("\\")) + 1);
export const isPicture = path => /\.(?:png|jpe?g|webp|gif|svg)$/i.test(path);
export const isLoopback = host => ["localhost", "127.0.0.1", "[::1]", "0.0.0.0", "[::]"].includes(host);

function absoluteFile(path) {
  const windows = /^[a-z]:[\\/]/i.test(path);
  if (!windows && !path.startsWith("/")) throw Error("An absolute file path is required.");
  const parts = (windows ? path.replaceAll("\\", "/") : path).split("/");
  const url = new URL("file://" + (windows ? "/" + parts.shift() + "/" : "") + parts.map(encodeURIComponent).join("/"));
  return decodeURIComponent(url.pathname.slice(windows ? 1 : 0));
}

export function resolveLocation(value, { on = null, cwd }, from = "terminal") {
  let raw = value.trim();
  if (!raw || /[\0-\x1f\x7f]/.test(raw)) throw Error("Enter a URL or file path.");
  if (/^(?:localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0|\[::\]):\d/i.test(raw)) raw = "http://" + raw;
  if (/^https?:\/\//i.test(raw)) {
    const url = new URL(raw);
    if (url.username || url.password || url.port === "0") throw Error("Invalid web address.");
    return { url: url.href, on };
  }
  if (/^file:/i.test(raw)) {
    if (!/^file:\/{2,}/i.test(raw) || /\\|%2f|%5c/i.test(raw)) throw Error("Invalid file URL.");
    const url = new URL(raw);
    if (url.host || url.pathname.startsWith("//")) throw Error("Use file:/// with the current machine’s path.");
    raw = decodeURIComponent(url.pathname).replace(/^\/([a-z]:\/)/i, "$1");
  } else if (from === "markdown") {
    if (/^[?#]/.test(raw)) throw Error("Choose a file or web link.");
    raw = decodeURIComponent(raw.split(/[?#]/, 1)[0]);
  }
  if (!raw || /[\0-\x1f\x7f]/.test(raw) || /^[\\/]{2}/.test(raw) ||
      (/^[a-z][\w+.-]*:/i.test(raw) && !/^[a-z]:[\\/]/i.test(raw))) throw Error("Unsupported address.");
  if (!/^(?:\/|[a-z]:[\\/])/i.test(raw)) {
    if (!cwd || raw.startsWith("~") || raw.startsWith("\\")) throw Error("Use an absolute path.");
    raw = cwd.replace(/[\\/]+$/, "") + "/" + raw;
  }
  return { path: absoluteFile(raw), on };
}

export function previewFile({ path, on }) {
  openOverlay({ mod, kind: "dialog", width: 0.82, height: 0.86, props: { preview: { path, on } } });
}

export function confirmPreview(resource) {
  openOverlay({ mod, kind: "dialog", width: 500, height: 164, props: { confirmPreview: resource } });
}

export function follow(value, origin, cx) {
  const resource = resolveLocation(value, origin, "markdown");
  if (resource.path) return previewFile(resource);
  if (resource.on && isLoopback(new URL(resource.url).hostname)) return confirmPreview(resource);
  cx.open_url(resource.url);
}
