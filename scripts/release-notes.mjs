import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const tag = process.argv[2];
const manifest = readFileSync("herdr-plugin.toml", "utf8");
const version = manifest.match(/^version = "([^"]+)"$/m)?.[1];
if (!version || tag !== "v" + version) {
  throw new Error(`Release tag ${tag} must match version in herdr-plugin.toml (${version})`);
}

const repo = process.env.GITHUB_REPOSITORY || "UNICKCHENG/Herdr-Git-Workspace";
const url = `${process.env.GITHUB_SERVER_URL || "https://github.com"}/${repo}`;
const archive = `herdr-git-workspace-${tag}.zip`;
const download = `${url}/releases/download/${tag}/${archive}`;

function git(...args) {
  return execFileSync("git", args, { encoding: "utf8" }).trimEnd();
}

// Include changes shipped in release candidates in the next stable release.
const base = git("describe", "--first-parent", "--tags", "--abbrev=0", "--always",
  "--match", "v[0-9]*.[0-9]*.[0-9]*", "--exclude", "*-*", "--exclude", tag);
const range = base.startsWith("v") ? `${base}..HEAD` : "HEAD";
const subjects = git("log", "--first-parent", "--no-merges", "--format=%s", range);
const highlights = [];
for (const subject of subjects.split("\n")) {
  // GitHub lists merged PRs, including standard squash titles, separately.
  if (/\(#\d+\)$/.test(subject)) continue;
  const match = /^(feat|fix|perf|revert)(?:\([^)]+\))?(!)?:\s+(.+)$/i.exec(subject);
  if (!match) continue;
  const title = match[3].replace(/ in v\d+\.\d+\.\d+(?:-[\w.-]+)?$/, "");
  const text = title[0].toUpperCase() + title.slice(1);
  const escaped = text.replace(/[\\`*_{}[\]()<>!|@#&~]/g, "\\$&");
  highlights.push(`- ${match[2] ? "**Breaking change** " : ""}${escaped}`);
}

if (highlights.length) {
  console.log("## Highlights\n\n" + highlights.slice(0, 12).join("\n") + "\n");
}
console.log(`## Installation

Install this version with the [Herdr CLI](${url}/blob/${tag}/INSTALL.md#herdr-cli) and Node.js 22+.

\`\`\`sh
herdr plugin install ${repo} --ref ${tag}
\`\`\`

For manual installation, download [${archive}](${download}) and its [SHA-256 checksum](${download}.sha256). Follow the [installation and upgrade guide](${url}/blob/${tag}/INSTALL.md).

Select **Herdr-Git-Workspace** in Herdr App settings. Git is required on the repository host.`);
