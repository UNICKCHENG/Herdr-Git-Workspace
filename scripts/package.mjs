// Build a Herdr Gallery layout from the checkout, without personal App state.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync, copyFileSync, lstatSync, mkdirSync, mkdtempSync, readFileSync,
  rmSync, utimesSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { root, runtimeFiles } from "./layout.mjs";

const tag = process.argv[2];
const number = "(?:0|[1-9][0-9]*)";
const identifier = `(?:${number}|[0-9]*[A-Za-z-][0-9A-Za-z-]*)`;
const version = new RegExp(`^v${number}\\.${number}\\.${number}(?:-${identifier}(?:\\.${identifier})*)?$`);
if (!tag || !version.test(tag)) {
  console.error("Usage: node scripts/package.mjs v1.2.3 or v1.2.3-rc.1");
  process.exit(1);
}

const name = `herdr-git-workspace-${tag}`;
const runtime = runtimeFiles();
const files = [
  "INSTALL.md", "LICENSE", "RECIPE.md", "preview.png", "licenses/Herdr-App.txt",
  "licenses/Lucide.txt", ...runtime,
];
// Refuse to ship local scripts or icons that have not been added to Git.
execFileSync("git", ["ls-files", "--error-unmatch", "--", ...runtime], { cwd: root });

const stage = mkdtempSync(join(tmpdir(), "herdr-package-"));
try {
  const entries = files.sort().map(file => {
    const source = join(root, file);
    const entry = `${name}/${file}`;
    const dest = join(stage, entry);
    if (!lstatSync(source).isFile()) throw new Error(`Expected a regular file: ${file}`);
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(source, dest);
    // Keep ZIP metadata independent of checkout time and local permissions.
    chmodSync(dest, 0o644);
    utimesSync(dest, 946684800, 946684800);
    return entry;
  });
  const archive = name + ".zip";
  execFileSync("zip", ["-Xq", archive, ...entries], {
    cwd: stage, env: { ...process.env, TZ: "UTC", ZIPOPT: "" },
  });
  const data = readFileSync(join(stage, archive));
  const digest = createHash("sha256").update(data).digest("hex");
  const out = join(root, "dist");
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, archive), data);
  writeFileSync(join(out, archive + ".sha256"), `${digest}  ${archive}\n`);
  console.log(`${digest}  dist/${archive}`);
} finally {
  rmSync(stage, { recursive: true, force: true });
}
