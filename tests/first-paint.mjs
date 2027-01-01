import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

// Record the actual render branches while the first filesystem/Git request is pending.
const messages = [];
function widget() {
  return new Proxy({}, { get(_, name, view) {
    return (arg, fn) => {
      if (name === "when" && arg) fn(view);
      if (name === "child" && typeof arg === "string") messages.push(arg);
      return view;
    };
  } });
}

function render(panel, cx) {
  messages.length = 0;
  cx.rendering = true;
  try { panel.render(cx); } finally { cx.rendering = false; }
  return messages.filter(text => /^(Loading|Reading|Finding repositories|Refreshing|No |Working tree clean)/.test(text));
}

const panels = [];
for (const [id, path, name] of [
  ["files", "herdr-git-workspace-files/main", "Files"],
  ["changes", "herdr-git-workspace-git/changes", "Changes"],
  ["git", "herdr-git-workspace-git/main", "Git"],
  ["prs", "herdr-git-workspace-forge/main", "Forge"],
]) {
  const state = {root:"/project", visible:true, active:id, resets:0};
  const timers = new Set(), jobs = [];
  const cx = {
    notify() { assert(!cx.rendering, `${id} notified during render`); },
    spawn(fn) {
      if (id === "prs") assert(!cx.rendering, "Forge started work during render");
      jobs.push(fn);
    },
    new: () => ({set_props(){}}),
    timer: { every(ms, fn) { state.poll = fn; }, after(ms, fn) {
      const task = {ms, fn};
      timers.add(task);
      return {cancel:()=>timers.delete(task)};
    } },
  };
  function fire(ms) {
    for (const task of [...timers]) if (task.ms === ms && timers.delete(task)) task.fn(cx);
  }
  const context = vm.createContext({
    View: class {}, ScrollHandle: {new:()=>({scroll_to_item(){state.resets++;}})},
    props: () => ({bare:true}), checking: () => false,
    Input: {new:widget}, Popover: {new:widget},
    InputState: {new:()=>({value(){return this.text || "";}, on(k,fn){this[k]=fn;},
      set_value(text){this.text=text;this.change({},cx);}})},
    Dialog: class {
      message = {set_value(){}};
      groups(){return [];}
      compose(){return widget();}
      dispose(){}
    },
    localStorage: {getItem:()=>null}, settings:()=>({}),
    theme: () => ({}), window: () => state, win: () => state, appWindow: () => state,
    focused: () => ({cwd:state.root}), spaces: () => [], lastSwitch: () => null,
    layout: () => ({id:"panel",children:[{active:state.active}]}), revision: () => 0,
    location: () => ({root:state.root}), div: widget, h_flex: widget, v_flex: widget,
    Scrollbar: {vertical:widget},
    svg(path) { if (path.endsWith("/spinner.svg")) messages.push("Loading icon"); return widget(); },
  });
  const source = file => readFileSync("mods/" + file + ".js", "utf8")
    .replace(/^import .*$/gm, "").replaceAll("export default ", "").replaceAll("export ", "");
  if (id === "files") {
    vm.runInContext(source("herdr-git-workspace-files/resources"), context);
    vm.runInContext(source("herdr-git-workspace-files/media"), context);
    vm.runInContext(source("herdr-git-workspace-files/scroll"), context);
    vm.runInContext(source("herdr-git-workspace-files/applications"), context);
    vm.runInContext(source("herdr-git-workspace-files/desktop"), context);
    vm.runInContext(source("herdr-git-workspace-files/viewer"), context);
  } else if (id !== "prs") vm.runInContext(source("herdr-git-workspace-git/ui"), context);
  if (id === "changes") vm.runInContext(source("herdr-git-workspace-git/review"), context);
  const Panel = vm.runInContext(source(path) + "\n" + name, context);
  const panel = new Panel(cx);
  panel.init?.({}, cx);
  panels.push({panel, cx, fire, state, context, jobs, run:()=>jobs.shift()(cx)});
}

const first = panels.flatMap(({panel,cx}) => render(panel,cx));
const [files, changes, git, forge] = panels;
files.panel.show("README.md", files.cx);
first.push(...render(files.panel,files.cx));
files.panel.show(null);
changes.panel.pick({path:"README.md"}, true, changes.cx);
const preview = {render: () => changes.panel.preview.patch({})};
first.push(...render(preview,changes.cx));
assert.deepEqual(first, [],
  "Fast first opens must not flash busy or empty messages");
for (const {panel,cx,fire,jobs} of panels) {
  fire(150);
  const hints = render(panel,cx).filter(text=>text!=="Loading icon");
  if (panel === forge.panel) assert(hints.includes("Finding repositories…"));
  else assert.equal(hints.length, 1, "Slow loads still need feedback");
  jobs.length = 0; // Leave startup I/O pending. Run only the new requests below.
}
assert.deepEqual(render(preview,changes.cx), ["Loading diff…"]);
function visit(view, root) {
  view.state.root = root;
  render(view.panel, view.cx);
}

files.panel.show("README.md", files.cx);
visit(files, "/other");
assert(!files.panel.viewer);
visit(files, "/project");
assert.equal(files.panel.viewer.path, "/project/README.md");
files.panel.loading = false;
files.panel.context.pollAt = 0;
const pending = files.jobs.length;
for (const [visible, active] of [[false,"files"], [true,"git"], [true,"files"]]) {
  Object.assign(files.state, {visible, active});
  files.state.poll(files.cx);
  render(files.panel, files.cx);
  assert.equal(files.jobs.length, pending + Number(visible && active === "files"));
}

const clean = () => ({branch:"topic", count:0, staged:[], changes:[], conflicts:[]});
const {panel, context, cx, run} = changes;
const roots = [];
context.findRepo = async at => { roots.push(at.root); return {...at, on:"remote"}; };
context.status = async () => clean();
visit(changes, "/work");
changes.fire(0);
await run();
render(panel,cx);
assert(messages.includes("topic"));
visit(changes, "/other");
assert.deepEqual(messages, ["Changes"], "No previous repository or actions during the switch");
changes.fire(0);
await run();
visit(changes, "/work");
changes.fire(0);
assert(panel.form && panel.stale);
context.status = async () => { throw Error("offline"); };
await run();
assert.deepEqual(roots, ["/work", "/other", "/work"]);
assert(panel.stale && panel.error.includes("offline"), "Failed validation keeps the snapshot locked");

// Run status and numstat separately to inspect the frame between the two.
context.status = async () => ({...clean(), count:2, changes:[{path:"a",mark:"M"},{path:"b",mark:"M"}]});
context.git = async () => "3\t2\ta\0" + "4\t1\tb\0";
panel.refresh(cx);
await run();
await run();
assert.equal(panel.stale,false);
context.status = async () => ({...clean(), count:2, changes:[{path:"a",mark:"M"},{path:"b",mark:"D"}]});
context.git = async () => { throw Error("numstat failed"); };
panel.refresh(cx);
await run();
const [same, changed] = panel.form.s.changes;
assert.deepEqual([same.add,same.del,changed.add,changed.del], [3,2,undefined,undefined]);
await run();
assert.deepEqual([same.add,same.del], [undefined,undefined]);
context.status = async () => { throw Error("offline"); };
panel.refresh(cx);
await run();
assert(panel.form && panel.stale, "A failed background refresh also locks a previously live form");

git.context.findRepo = async at => at;
git.context.status = async () => clean();
git.context.history = async () => Array.from({length:61}, (_,i)=>({id:String(i),refs:"",parents:[],time:0}));
visit(git, "/work");
await git.run();
const log = git.panel;
assert(log.more && log.rows.length && log.cache.size);
visit(git, "/other");
assert(!log.repo && !log.rows.length);
await git.run();
git.context.findRepo = async () => { throw Error("not a git repository"); };
visit(git, "/work");
assert(log.stale && log.more);
await git.run();
assert.match(log.error, /Open a Git repository/);
assert(!log.snapshots.has(log.key));
assert.deepEqual([log.repo,log.s,log.rows.length,log.graphs.length,log.more,log.cache.size,log.span,log.limit],
  [null,null,0,0,false,0,1,60]);

// Expired list, fresh scan. Pruning a removed project used to notify inside render.
const {listCache, scans} = vm.runInContext("({listCache,scans})",forge.context);
const key = JSON.stringify({root:"/work"});
listCache.set(JSON.stringify([key,"prs","open"]), {time:Date.now()-70000,
  pages:new Map([["gone",{rows:[]}]]),info:{count:1,projects:[{key:"gone"}]}});
scans.set(key,{time:Date.now(),info:{count:0,projects:[]}});
forge.context.loadProjects = async () => {};
forge.panel.input.set_value("query");
const resets = forge.state.resets;
visit(forge, "/work");
assert.equal(forge.state.resets, resets+1);
assert.equal(forge.panel.input.value(), "");
assert(forge.panel.pages.has("gone"));
forge.fire(0);
await forge.run();
assert.equal(forge.panel.pages.size,0);
assert(!forge.panel.error);
console.log("PASS first paint, delayed feedback, folder switches and refreshes for Files, Changes, Git and Forge");
