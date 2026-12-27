import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import vm from "node:vm";

const source = readFileSync("mods/herdr-git-workspace-files/main.js", "utf8");
const code = source.slice(source.indexOf("async function markIgnored"), source.indexOf("export default class"));
let calls = [];
const exec = (command, args) => new Promise(done => {
  calls.push(command);
  if (command === "powershell") return done({ code: 0, stdout: JSON.stringify(windowsEntries), stderr: "" });
  execFile(command, args, (error, stdout, stderr) => done({ code: error?.code ?? 0, stdout, stderr }));
});
let platform = "macos", windowsEntries;
const { directory } = vm.runInNewContext(code + ";({directory})",
  { exec, window: () => ({ platform }), settings: () => ({}) });

// The workspace itself is a plain folder holding several repositories.
const cwd = resolve(mkdtempSync("scratch/ignored-"));
const put = (path, value = "") => { mkdirSync(dirname(join(cwd, path)), { recursive: true }); writeFileSync(join(cwd, path), value); };
const git = (repo, ...args) => execFileSync("git", args, { cwd: join(cwd, repo) });
put("a/.gitignore", "dist/\n*.log\n!keep.log\n中文*\n-dash\n:(top)x\nvendor/\nlink/\n");
for (const file of ["dist/out.js", "src/a.js", "src/debug.log", "keep.log", "x.log", "tracked.log", "中文 文件", "-dash", ":(top)x"]) put("a/" + file);
symlinkSync("dist", join(cwd, "a/link"));
git("a", "init", "-q");
git("a", "add", "-f", "tracked.log");
put("a/vendor/inner/.gitignore", "tmp\n");
put("a/vendor/inner/tmp");
put("a/vendor/inner/code.js");
git("a/vendor/inner", "init", "-q");
put("b/.gitignore", "src\n");
put("b/src/a.js");
put("b/x.log");
git("b", "init", "-q");
mkdirSync(join(cwd, "empty"));

const ignored = async path => [...await directory(join(cwd, path), null)].filter(e => e.ignored).map(e => e.name).sort();
const expected = {
  "": [], "empty": [],
  "a": ["-dash", ":(top)x", "dist", "vendor", "x.log", "中文 文件"],
  "a/src": ["debug.log"],
  "a/dist": ["out.js"],
  "a/vendor/inner": ["tmp"], // A nested repository uses its own rules.
  "b": ["src"], "b/src": ["a.js"],
};
for (const [path, names] of Object.entries(expected)) {
  calls = [];
  assert.deepEqual(await ignored(path), names.sort(), path || "workspace");
  assert.deepEqual(calls, ["sh"], "one command per folder");
}
assert.equal((await directory(join(cwd, "a"), null)).length, 11);
assert.equal((await directory(join(cwd, "empty"), null)).length, 0);
await assert.rejects(directory(join(cwd, "missing"), null));

for (let i = 0; i < 510; i++) put(`a/many/${i}.log`);
const many = await directory(join(cwd, "a/many"), null);
assert.equal(many.length, 501);
assert(many.every(e => e.ignored));

platform = "windows";
windowsEntries = many.map(({ name, dir }) => ({ name, dir }));
assert((await directory(join(cwd, "a/many"), null)).every(e => e.ignored));
windowsEntries = { name: "src", dir: true };
assert.deepEqual(await ignored("b"), ["src"]);
console.log("PASS ignored files in plain folders, sibling and nested repositories");
