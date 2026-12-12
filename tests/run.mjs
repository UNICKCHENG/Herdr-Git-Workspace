// Run against a temporary App home and local Git remotes only.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { layout, mods, root, runtimeFiles } from "../scripts/layout.mjs";

const { values } = parseArgs({ options: {
  native: { type: "boolean" }, only: { type: "string" }, package: { type: "string" },
} });
const suites = readdirSync(import.meta.dirname).filter(f => f.endsWith(".mjs") && f !== "run.mjs").sort();
if (values.only) assert(suites.includes(values.only + ".mjs"), "Unknown test suite");
const temp = mkdtempSync(join(tmpdir(), "herdr-git-tests-"));
const home = join(temp, "app");
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("GIT_")));
Object.assign(env, {
  GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_ALLOW_PROTOCOL: "file",
  GIT_TERMINAL_PROMPT: "0", LC_ALL: "C", HERDR_APP_HOME: home,
});
const options = { cwd: temp, env, encoding: "utf8" };

function testInstall() {
  const installer = join(root, "scripts/install.mjs");
  const install = (...args) => execFileSync(process.execPath, [installer, ...args], options);
  install();
  assert.match(install(), /Installed 0 new files/);
  install("--check");
  const conflict = join(temp, "collision");
  mkdirSync(join(conflict, "mods/forge"), { recursive: true });
  const existing = join(conflict, "mods/forge/main.js");
  writeFileSync(existing, "local edits");
  const fail = spawnSync(process.execPath, [installer, "--home", conflict], options);
  assert.equal(fail.status, 1);
  assert.match(fail.stderr, /conflicts/);
  assert.equal(readFileSync(existing, "utf8"), "local edits");
  assert.deepEqual(readdirSync(conflict), ["mods"]);
  const link = join(temp, "linked");
  mkdirSync(link);
  symlinkSync(join(conflict, "mods"), join(link, "mods"));
  assert.equal(spawnSync(process.execPath, [installer, "--home", link], options).status, 1);
  console.log("PASS installation, repeat install, verification, conflicts and symlinks");
}

function testPackage(path) {
  const archive = resolve(path);
  const name = basename(archive, ".zip");
  const hash = createHash("sha256").update(readFileSync(archive)).digest("hex");
  assert.equal(readFileSync(archive + ".sha256", "utf8"), `${hash}  ${name}.zip\n`);
  const files = readdirSync(home, { recursive: true, withFileTypes: true })
    .filter(f => f.isFile()).map(f => relative(home, join(f.parentPath, f.name)));
  const docs = ["RECIPE.md", "preview.png", "INSTALL.md", "licenses/Herdr-App.txt", "licenses/Lucide.txt"];
  const entries = execFileSync("unzip", ["-Z1", archive], options).trimEnd().split("\n");
  assert.deepEqual(entries.sort(), [...files, ...docs].map(f => name + "/" + f).sort());
  execFileSync("unzip", ["-q", archive], options);
  const extracted = join(temp, name);
  for (const file of [...files, ...docs]) {
    assert.deepEqual(readFileSync(join(extracted, file)), readFileSync(join(docs.includes(file) ? root : home, file)));
  }
  console.log("PASS SHA-256, Gallery structure and extracted file contents");
  return extracted;
}

function testLayout(source) {
  const tree = JSON.parse(readFileSync(join(source, layout), "utf8"));
  assert.equal(tree.title, "Herdr-Git");
  assert.equal(tree.preview, "mods/sheet-git/preview.svg");
  const blocks = new Map();
  function visit(node) {
    assert(!blocks.has(node.id), `Duplicate layout node: ${node.id}`);
    blocks.set(node.id, node.content);
    node.children?.forEach(visit);
  }
  visit(tree);
  const expected = { files: "files-git", changes: "git-panel", git: "git-panel",
    prs: "forge", issues: "forge", tabs: "sheet-git" };
  for (const [id, mod] of Object.entries(expected)) assert.equal(blocks.get(id).mod, mod);
  for (const id of ["prs", "issues"]) assert.equal(blocks.get(id).props.kind, id);
  assert.equal(blocks.get("changes").props.role, "changes");
  const files = runtimeFiles(source);
  const icons = files.filter(f => f.endsWith(".svg")).map(f => join(source, f));
  for (const icon of icons) assert.match(readFileSync(icon, "utf8"), /<svg\b[\s\S]*<\/svg>/);
  if (process.platform === "darwin") execFileSync("xmllint", ["--nonet", "--noout", ...icons], options);
  for (const file of files.filter(f => f.endsWith(".js"))) {
    const code = readFileSync(join(source, file), "utf8");
    for (const [, dep] of code.matchAll(/from ["'](\.\/.+?)["']/g)) {
      assert(files.includes(join(dirname(file), dep)), `Missing import ${dep} in ${file}`);
    }
  }
  console.log("PASS layout, mod imports and SVG assets");
}

try {
  testInstall();
  const source = values.package ? testPackage(values.package) : home;
  testLayout(source);
  cpSync(join(source, "mods"), join(temp, "mods"), { recursive: true });
  mkdirSync(join(temp, "scratch"));
  for (const suite of suites) {
    if (values.only && suite !== values.only + ".mjs") continue;
    execFileSync(process.execPath, [join(import.meta.dirname, suite)], { ...options, stdio: "inherit" });
  }
  if (values.native) {
    for (const mod of mods) {
      execFileSync("herdr-app", ["check", join(home, "mods", mod)], {
        ...options, stdio: "inherit", timeout: 30000,
      });
    }
  }
} finally {
  rmSync(temp, { recursive: true, force: true });
}
