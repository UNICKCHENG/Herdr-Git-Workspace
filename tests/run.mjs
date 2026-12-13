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
const temp = mkdtempSync(join(tmpdir(), "herdr-git-workspace-tests-"));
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
  mkdirSync(join(conflict, "mods/herdr-git-workspace-forge"), { recursive: true });
  const existing = join(conflict, "mods/herdr-git-workspace-forge/main.js");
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

function testPluginUpdate() {
  const src = join(temp, "checkout");
  const app = join(temp, "managed");
  const manifest = readFileSync(join(root, "herdr-plugin.toml"), "utf8");
  assert.match(manifest, /^id = "herdr-git-workspace"$/m);
  const command = JSON.parse(manifest.match(/^command = (.+)$/m)[1]);
  assert.deepEqual(command, ["node", "scripts/install.mjs", "--managed"]);
  for (const file of ["scripts/install.mjs", "scripts/layout.mjs", ...runtimeFiles()]) {
    cpSync(join(root, file), join(src, file));
  }
  const update = () => spawnSync(process.execPath, command.slice(1), {
    ...options, cwd: src, env: { ...env, HERDR_APP_HOME: app },
  });
  const mod = "mods/herdr-git-workspace-forge/main.js";
  const old = "mods/herdr-git-workspace-forge/old.js";
  const added = "mods/herdr-git-workspace-forge/added.js";
  const read = file => readFileSync(join(app, file), "utf8");
  // Unprefixed names may belong to a previous release or unrelated plugins.
  const legacy = ["layouts/git-files.json", "mods/forge/main.js", "mods/sheet-git/main.js",
    "mods/files-git/main.js", "mods/git-panel/main.js", "mods/sheet-git/.herdr-git-workspace.json"];
  for (const file of legacy) {
    mkdirSync(dirname(join(app, file)), { recursive: true });
    writeFileSync(join(app, file), "unrelated content");
  }
  writeFileSync(join(src, old), "// old");
  assert.equal(update().status, 0);
  const original = read(mod);
  rmSync(join(src, old));
  writeFileSync(join(src, added), "// added");
  writeFileSync(join(src, mod), "// new version");
  writeFileSync(join(app, old), "// local edit");
  const conflict = update();
  assert.equal(conflict.status, 1);
  assert.match(conflict.stderr, /conflicts/);
  assert.equal(read(mod), original);
  assert.equal(read(old), "// local edit");
  assert.throws(() => read(added), { code: "ENOENT" });
  writeFileSync(join(app, old), "// old");
  assert.equal(update().status, 0);
  assert.equal(read(mod), "// new version");
  assert.equal(read(added), "// added");
  assert.throws(() => read(old), { code: "ENOENT" });
  writeFileSync(join(app, mod), "// local edit");
  assert.equal(update().status, 1);
  assert.equal(read(mod), "// local edit");
  for (const file of legacy) assert.equal(read(file), "unrelated content");
  console.log("PASS CLI updates, added and retired files, local edits and legacy names");
}

function testPackage(path) {
  const archive = resolve(path);
  const name = basename(archive, ".zip");
  const hash = createHash("sha256").update(readFileSync(archive)).digest("hex");
  assert.equal(readFileSync(archive + ".sha256", "utf8"), `${hash}  ${name}.zip\n`);
  const files = readdirSync(home, { recursive: true, withFileTypes: true })
    .filter(f => f.isFile()).map(f => relative(home, join(f.parentPath, f.name)));
  const docs = ["RECIPE.md", "preview.png", "INSTALL.md", "LICENSE", "licenses/Herdr-App.txt", "licenses/Lucide.txt"];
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
  assert.equal(layout, "layouts/herdr-git-workspace.json");
  for (const name of mods) assert.match(name, /^herdr-git-workspace-/);
  const tree = JSON.parse(readFileSync(join(source, layout), "utf8"));
  assert.equal(tree.title, "Herdr-Git-Workspace");
  assert.equal(tree.preview, "mods/herdr-git-workspace-tabs/preview.svg");
  const blocks = new Map();
  function visit(node) {
    assert(!blocks.has(node.id), `Duplicate layout node: ${node.id}`);
    blocks.set(node.id, node.content);
    node.children?.forEach(visit);
  }
  visit(tree);
  const expected = { files: "herdr-git-workspace-files", changes: "herdr-git-workspace-git", git: "herdr-git-workspace-git",
    prs: "herdr-git-workspace-forge", issues: "herdr-git-workspace-forge", tabs: "herdr-git-workspace-tabs" };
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
  testPluginUpdate();
  const source = values.package ? testPackage(values.package) : home;
  testLayout(source);
  cpSync(join(source, "mods"), join(temp, "mods"), { recursive: true });
  mkdirSync(join(temp, "scratch"));
  for (const suite of suites) {
    if (values.only && suite !== values.only + ".mjs") continue;
    execFileSync(process.execPath, [join(import.meta.dirname, suite)], { ...options, stdio: "inherit" });
  }
  if (values.native) {
    // The normal Files check only displays the tree. Exercise each file surface
    // without reading real workspace files, opening other apps, or writing edits.
    const viewer = join(home, "mods/viewer-check");
    cpSync(join(home, "mods/herdr-git-workspace-files"), viewer, { recursive: true });
    writeFileSync(join(viewer,"main.js"), `
      import { View } from "gpui-kit";
      import { h_flex, v_flex } from "gpui-base";
      import { theme } from "herdr";
      import { FileView } from "./viewer.js";
      import { PreviewConfirmation } from "./address.js";
      import { Ports } from "./ports.js";
      import { handleLink } from "./link.js";
      import { markdownParts } from "./media.js";
      import { FloatingScroll } from "./scroll.js";
      export default class ViewerCheck extends View {
        init(_, cx) {
          this.confirmation = new PreviewConfirmation({ on: "server", url: "http://localhost:5173" });
          this.ports = new Ports({ root: "/example", on: "server" }, cx);
          this.ports.loaded = true;
          this.ports.detected = [{ port: 5173, host: "127.0.0.1", name: "node", pid: "1830" }];
          this.files = ["notes.md", "main.js", "draft.md", "book.xlsx", "remote.md", "logo.png", "page.html", "art.svg"].map((name,i) => {
            const doc = new FileView("/example/"+name, i===4 || i===6 ? "server" : null, () => {},
              {apps:new FloatingScroll(cx), markdown:new FloatingScroll(cx)});
            if (i!==4) doc.apps = { name:"Example", choices:[{name:"Another editor",path:"/Example.app"}], chooser:true };
            if (i===3) {
              doc.menu = true;
              doc.apps.choices = Array.from({length:20}, (_,n)=>({name:"Editor "+n,path:"/Editor"+n+".app"}));
              doc.scroll.apps.paint({top:8, height:70, wide:true});
            }
            if (!doc.type) doc.openText("# Title\\n\\nA line of **Markdown**.\\n");
            if (i===0) {
              doc.parts = markdownParts("Sample\\n\\n![Logo](logo.png)",doc.path,null);
              doc.parts[1].asset = "mods/herdr-git-workspace-files/globe.svg";
            }
            if (doc.picture) doc.asset = "mods/herdr-git-workspace-files/globe.svg";
            if (doc.html) doc.openText("<h2>Hello</h2>");
            if (i===2 || i===4) doc.mode(true,cx);
            if (i===2) { doc.dirty=true; doc.confirm=true; doc.error="Local edits"; }
            return doc;
          });
        }
        render() {
          return h_flex().child(v_flex().w(840).h(554).child(this.ports.render()))
            .child(v_flex().w(500).h(164).child(this.confirmation.render())).children(this.files.map((doc,i) =>
            v_flex().id("document-"+i).w(280).h(500).child(doc.render(theme()))));
        }
      }
    `);
    // A normal herdr-git-workspace-git check opens the history list. Render the overlay as
    // well, using a separate copy so the installed module stays untouched.
    const fixture = join(home, "mods/review-check");
    cpSync(join(home, "mods/herdr-git-workspace-git"), fixture, { recursive: true });
    writeFileSync(join(fixture,"main.js"), `
      import { View } from "gpui-kit";
      import { Review } from "./review.js";
      export default class ReviewCheck extends View {
        init(_, cx) {
          const item = { id:"0123456789", title:"Test", author:"Example", time:0, parents:[] };
          const review = this.review = new Review({ repo:{root:"/example"}, item }, cx);
          review.loading = false;
          review.body = "Commit message\\n".repeat(10);
          review.files = Array.from({length:40}, (_,i)=>({path:"src/file"+i, mark:"M", add:1, del:0}));
          review.file = review.files[0];
          review.diff = {width:200, rows:Array.from({length:500},(_,i)=>({
            left:"", right:String(i+1), kind:"+", content:"Sample line ".repeat(18)
          }))};
        }
        render() { return this.review.render(); }
      }
    `);
    const composer = join(home, "mods/composer-check");
    cpSync(join(home, "mods/herdr-git-workspace-git"), composer, { recursive: true });
    writeFileSync(join(composer,"main.js"), `
      import { View } from "gpui-kit";
      import { h_flex } from "gpui-base";
      import { Dialog } from "./dialogs.js";
      import { Changes } from "./changes.js";
      export default class ComposerCheck extends View {
        init(_, cx) {
          this.forms = [true, false].map(busy => {
            const inline = new Changes(cx);
            inline.width = busy ? 320 : 560;
            inline.height = 600;
            inline.repo = {root:"/example",on:busy?"SSH":null};
            const d = inline.form = new Dialog({mode:"commit",repo:inline.repo,inline},cx);
            d.s = {count:2,branch:"main",staged:[{mark:"M",path:"src/ui.js",add:3,del:2}],
              changes:[{mark:"?",path:"test.js"}],conflicts:[]};
            inline.preview.file=d.s.staged[0];
            inline.staged=true;
            if (busy) {
              d.busy = "Generate";
              d.phase = "Writing…";
            } else {
              d.message.set_value("fix(ui): show the subject\\n\\n" + "long body ".repeat(200));
              d.message.set_selected_range({start:0,end:0});
              d.expanded = true;
              d.style = "conventional";
            }
            return inline;
          });
        }
        render() {
          return h_flex().children(this.forms.map((d,i)=>h_flex().id("form"+i).w(d.width).h(d.height).child(d.render())));
        }
      }
    `);
    for (const mod of [...mods, "viewer-check", "review-check", "composer-check"]) {
      execFileSync("herdr-app", ["check", join(home, "mods", mod)], {
        ...options, stdio: "inherit", timeout: 30000,
      });
    }
  }
} finally {
  rmSync(temp, { recursive: true, force: true });
}
