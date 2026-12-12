// Maintenance helper for testing a checkout. Never activate or overwrite a layout.
import { lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { mods, root, runtimeFiles } from "./layout.mjs";

const { values } = parseArgs({ options: { home: { type: "string" }, check: { type: "boolean" } } });
const config = process.env.XDG_CONFIG_HOME || join(homedir(), ".config");
const home = resolve(values.home || process.env.HERDR_APP_HOME || join(config, "herdr-app"));
const generated = new Set(["gpui-kit.d.ts", "herdr.d.ts", "jsconfig.json", ".DS_Store"]);
const files = runtimeFiles();
const missing = [];
const conflicts = [];
const stat = path => lstatSync(join(home, path), { throwIfNoEntry: false });
const normalized = path => readFileSync(path, "utf8").replace(/\r\n/g, "\n").replace(/\n+$/, "");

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
  if (dir.startsWith("mods/")) {
    for (const file of readdirSync(join(home, dir))) {
      if (!generated.has(file) && !files.includes(`${dir}/${file}`)) conflicts.push(`${dir}/${file}`);
    }
  }
}
for (const file of files) {
  const entry = stat(file);
  if (!entry) missing.push(file);
  else if (!entry.isFile() || normalized(join(home, file)) !== normalized(join(root, file))) {
    conflicts.push(file);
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
  for (const file of missing) {
    const dest = join(home, file);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, readFileSync(join(root, file)), { flag: "wx" });
  }
  console.log(`Installed ${missing.length} new files under ${home}`);
}
