// CLI updates may replace only files that match the previous installation.
import { createHash, randomUUID } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { mods, root, runtimeFiles } from "./layout.mjs";

const { values } = parseArgs({ options: {
  home: { type: "string" }, check: { type: "boolean" }, managed: { type: "boolean" },
} });
const config = process.env.XDG_CONFIG_HOME || join(homedir(), ".config");
const home = resolve(values.home || process.env.HERDR_APP_HOME || join(config, "herdr-app"));
const generated = new Set(["gpui-kit.d.ts", "herdr.d.ts", "jsconfig.json", ".DS_Store"]);
const files = runtimeFiles();
const receipt = "mods/herdr-git-workspace-tabs/.herdr-git-workspace.json";
const missing = [];
const changed = [];
const obsolete = [];
const conflicts = [];
const stat = path => lstatSync(join(home, path), { throwIfNoEntry: false });
const normalized = path => readFileSync(path, "utf8").replace(/\r\n/g, "\n").replace(/\n+$/, "");
const digest = path => createHash("sha256").update(readFileSync(path)).digest("hex");

function stopIfConflicts() {
  if (conflicts.length) {
    console.error("Name conflicts detected. No files written.", ...conflicts);
    process.exit(1);
  }
}

// Check parents before traversing them so a symlink cannot redirect a copy.
for (const dir of ["mods", "layouts", ...mods.map(n => `mods/${n}`)]) {
  const entry = stat(dir);
  if (!entry) continue;
  if (!entry.isDirectory()) {
    conflicts.push(dir);
    stopIfConflicts();
  }
}

const record = stat(receipt);
if (record && !record.isFile()) {
  conflicts.push(receipt);
  stopIfConflicts();
}
const managed = values.managed && !values.check;
const previous = managed && record ? JSON.parse(readFileSync(join(home, receipt), "utf8")) : {};
const unmodified = file => managed && previous?.[file] === digest(join(home, file));
const hashes = {};

// Derive paths from the package and the destination, never from receipt keys.
for (const name of mods) {
  const dir = `mods/${name}`;
  if (!stat(dir)) continue;
  for (const leaf of readdirSync(join(home, dir))) {
    const file = `${dir}/${leaf}`;
    if (generated.has(leaf) || file === receipt || files.includes(file)) continue;
    if (/^[\w.-]+\.(js|svg)$/.test(leaf) && stat(file).isFile() && unmodified(file)) obsolete.push(file);
    else conflicts.push(file);
  }
}
for (const file of files) {
  const entry = stat(file);
  const source = join(root, file);
  const dest = join(home, file);
  if (managed) hashes[file] = digest(source);
  if (!entry) missing.push(file);
  else if (!entry.isFile()) conflicts.push(file);
  else if (managed ? digest(dest) !== hashes[file] : normalized(dest) !== normalized(source)) {
    if (unmodified(file)) changed.push(file);
    else conflicts.push(file);
  }
}
stopIfConflicts();
if (values.check) {
  if (missing.length) {
    console.error("Missing files:", ...missing);
    process.exit(1);
  }
  console.log(`Verified ${files.length} files under ${home}`);
} else {
  // Finish writing each replacement before Herdr's file watcher sees it.
  function replace(dest, data) {
    const tmp = join(dirname(dest), `.${randomUUID()}.tmp`);
    writeFileSync(tmp, data, { flag: "wx" });
    try {
      renameSync(tmp, dest);
    } catch (error) {
      unlinkSync(tmp);
      throw error;
    }
  }
  for (const file of files) {
    if (!missing.includes(file) && !changed.includes(file)) continue;
    const dest = join(home, file);
    mkdirSync(dirname(dest), { recursive: true });
    const data = readFileSync(join(root, file));
    if (missing.includes(file)) writeFileSync(dest, data, { flag: "wx" });
    else replace(dest, data);
  }
  for (const file of obsolete) unlinkSync(join(home, file));
  if (managed) {
    replace(join(home, receipt), JSON.stringify(hashes) + "\n");
  }
  console.log(`Installed ${missing.length} new files under ${home}. Updated ${changed.length}, removed ${obsolete.length}.`);
}
