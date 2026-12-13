import { appHome, exec } from "herdr";
import { Buffer } from "buffer";
import * as fs from "fs/promises";
import { folderOf, isPicture, resolveLocation } from "./resources.js";

// Keep the encoded transfer below exec's 8 MiB limit, including line breaks.
const limit = 5 * 1024 * 1024;
const assetDir = "data/herdr-git-workspace-files";
const files = new Set();
let cleanup;

async function prepare() {
  const dir = appHome() + "/" + assetDir;
  await fs.mkdir(dir, { recursive: true });
  // A crashed host may have missed close(). Only sweep our own stale assets.
  for (const entry of await fs.readdir(dir)) {
    const m = /^preview-(\d+)-[a-z0-9]+\.(png|jpe?g|webp|gif|svg)$/i.exec(entry);
    if (m && Date.now() - Number(m[1]) > 86400000) await fs.unlink(dir + "/" + entry).catch(() => {});
  }
}

export async function removeAsset(asset) {
  if (asset && files.delete(asset)) await fs.unlink(appHome() + "/" + asset).catch(() => {});
}

async function storeAsset(bytes, ext) {
  if (!bytes.length || bytes.length > limit) throw Error("Image is empty or exceeds 5 MiB.");
  cleanup ??= prepare().catch(err => { cleanup = null; throw err; });
  await cleanup;
  const path = assetDir + "/preview-" + Date.now() + "-" + Math.random().toString(36).slice(2) + "." + ext;
  await fs.writeFile(appHome() + "/" + path, bytes);
  files.add(path);
  return path;
}

function svgBytes(source) {
  if (!/<svg[\s/>]/i.test(source) || /<!ENTITY|<script\b|<foreignObject\b/i.test(source)) {
    throw Error("This SVG cannot be previewed.");
  }
  // GPUI rasterizes a color SVG at its declared size. Give small icons
  // a Retina-sized viewport in the temporary asset, retaining the viewBox.
  const preview = source.replace(/<svg\b[^>]*>/i, tag => {
    const box = /\sviewBox\s*=\s*["']([^"']+)["']/.exec(tag)?.[1]?.trim().split(/[\s,]+/).map(Number);
    if (box?.length !== 4 || !box.every(Number.isFinite) || box[2] <= 0 || box[3] <= 0) return tag;
    const factor = 1024 / Math.max(box[2], box[3]);
    const size = n => Math.max(1, Math.round(n * factor));
    return tag.replace(/\s(?:width|height)\s*=\s*("[^"]*"|'[^']*')/g, "")
      .replace("<svg", '<svg width="' + size(box[2]) + '" height="' + size(box[3]) + '"');
  });
  return Buffer.from(preview, "utf8");
}

const windowsRead = String.raw`
$p=$args[0]
$s=[IO.File]::OpenRead($p)
try {
  if ($s.Length -gt 5242880) { exit 2 }
  $r=New-Object IO.BinaryReader($s)
  [Convert]::ToBase64String($r.ReadBytes([int]$s.Length))
} finally { $s.Dispose() }`;

async function pictureBytes(path, on) {
  // Pass the filename as data, including on remote hosts. Bound the read
  // itself in case the file changes size during the transfer.
  const r = /^[a-z]:[\\/]/i.test(path)
    ? await exec("powershell", ["-NoProfile", "-NonInteractive", "-Command",
        "& {" + windowsRead + "} '" + path.replace(/['‘’‚‛]/g, "$&$&") + "'"], { on })
    : await exec("sh", ["-c", 'test -f "$1" && head -c 5242881 < "$1" | base64', "preview", path], { on });
  if (r.code === 2) throw Error("Image exceeds 5 MiB.");
  if (r.code || !r.stdout) throw Error("Could not read the image.");
  const bytes = Buffer.from(r.stdout.replace(/\s/g, ""), "base64");
  if (bytes.length > limit) throw Error("Image exceeds 5 MiB.");
  if (/\.svg$/i.test(path)) return svgBytes(bytes.toString("utf8"));
  const signature = bytes.slice(0, 12);
  if (!(signature[0] === 137 && signature[1] === 80 && signature[2] === 78 && signature[3] === 71 ||
        signature[0] === 255 && signature[1] === 216 && signature[2] === 255 ||
        signature[0] === 71 && signature[1] === 73 && signature[2] === 70 ||
        signature[0] === 82 && signature[1] === 73 && signature[8] === 87 && signature[9] === 69)) {
    throw Error("Unrecognized image format.");
  }
  return bytes;
}

export async function loadAsset(path, on, source) {
  const ext = path.split(".").pop().toLowerCase();
  const bytes = source === undefined ? await pictureBytes(path, on) : svgBytes(source);
  return storeAsset(bytes, ext);
}

// Leave Markdown layout to TextView. Lift only ordinary image references
// out of prose, preserving fenced examples and links around badges.
export function markdownParts(text, path, on) {
  const parts = [];
  let prose = "", fence = "", count = 0;
  const flush = () => { if (prose.trim()) parts.push({ text: prose }); prose = ""; };
  for (const line of text.split(/(?<=\n)/)) {
    const marker = /^ {0,3}(\x60{3,}|~{3,})/.exec(line)?.[1];
    if (marker || fence || /^(?:    |\t)/.test(line)) {
      if (!fence) fence = marker || "";
      else if (marker?.startsWith(fence)) fence = "";
      prose += line;
      continue;
    }
    let offset = 0;
    const pattern = /\x60[^\x60]*\x60|(!\[([^\]\n]*)\]\((?:<([^>\n]+)>|([^\s()]+))(?:\s+"[^"]*")?\))/g;
    for (const match of line.matchAll(pattern)) {
      if (!match[1] || /[\\[]/.test(line[match.index - 1] || "")) continue;
      const ref = match[3] || match[4];
      prose += line.slice(offset, match.index);
      offset = match.index + match[0].length;
      // Never fetch a network image just because a document was opened.
      if (/^(?:[a-z][\w+.-]*:|[\\/])/i.test(ref) || count >= 12) {
        prose += match[0].slice(1);
        continue;
      }
      try {
        const file = resolveLocation(ref, { cwd: folderOf(path), on }, "markdown");
        if (!isPicture(file.path)) throw Error();
        flush();
        parts.push({ path: file.path, label: match[2] || file.path.split(/[\\/]/).pop() });
        count++;
      } catch { prose += match[2] || "Image"; }
    }
    prose += line.slice(offset);
  }
  flush();
  return parts;
}
