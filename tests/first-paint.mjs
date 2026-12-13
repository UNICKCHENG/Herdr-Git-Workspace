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
  panel.render(cx);
  return messages.filter(text => /^(Loading|Reading|No |Working tree clean)/.test(text));
}

const panels = [];
for (const [id, path, name] of [
  ["files", "herdr-git-workspace-files/main", "Files"],
  ["changes", "herdr-git-workspace-git/changes", "Changes"],
  ["git", "herdr-git-workspace-git/main", "Git"],
]) {
  const timers = [];
  const cx = {
    notify() {}, spawn() {}, new: () => ({set_props(){}}),
    timer: { every() {}, after(ms, fn) { timers.push({ms, fn}); } },
  };
  const context = vm.createContext({
    View: class {}, ScrollHandle: {new:()=>({scroll_to_item(){}})}, props: () => ({}), checking: () => false,
    localStorage: {getItem:()=>null}, settings:()=>({}),
    theme: () => ({}), window: () => ({}), appWindow: () => ({}),
    focused: () => ({cwd:"/project"}), spaces: () => [], lastSwitch: () => null,
    layout: () => ({id:"panel",children:[{active:id}]}), revision: () => 0,
    location: () => ({root:"/project"}), div: widget, h_flex: widget, v_flex: widget,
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
  } else vm.runInContext(source("herdr-git-workspace-git/ui"), context);
  if (id === "changes") vm.runInContext(source("herdr-git-workspace-git/review"), context);
  const Panel = vm.runInContext(source(path) + "\n" + name, context);
  const panel = new Panel(cx);
  panel.init?.({}, cx);
  panels.push({panel, cx, timers});
}

const first = panels.flatMap(({panel,cx}) => render(panel,cx));
const [files, changes] = panels;
files.panel.show("README.md", files.cx);
first.push(...render(files.panel,files.cx));
files.panel.show(null);
changes.panel.pick({path:"README.md"}, true, changes.cx);
const preview = {render: () => changes.panel.preview.patch({})};
first.push(...render(preview,changes.cx));
assert.deepEqual(first, [],
  "Fast first opens must not flash busy or empty messages");
for (const {panel,cx,timers} of panels) {
  for (const {ms,fn} of timers) if (ms <= 250) fn(cx);
  assert.equal(render(panel,cx).filter(text=>text!=="Loading icon").length, 1, "Slow loads still need feedback");
}
assert.deepEqual(render(preview,changes.cx), ["Loading diff…"]);
console.log("PASS first paint and slow-load feedback for Files, Changes and Git");
