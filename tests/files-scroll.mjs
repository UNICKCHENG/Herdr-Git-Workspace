import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync("mods/herdr-git-workspace-files/scroll.js", "utf8")
  .replace(/^import .*$/gm, "").replace("export class", "class");
let now = 0, pending, content = 210, y = 0;
const handle = {
  viewport_size: () => ({ height: 210 }), content_size: () => ({ height: content }),
  offset: () => ({ y }), scroll_to_item(index) { assert.equal(index, 0); y = 0; },
};
const cx = {
  new(Thumb) {
    const thumb = new Thumb();
    thumb.init();
    thumb.set_props = props => thumb.update(props);
    return thumb;
  },
  timer: { after(ms, fn) {
    assert(!pending, "only one pending frame per list");
    pending = { at: now + ms, fn };
    return { cancel() { pending = null; } };
  } },
};
function advance(ms) {
  const end = now + ms;
  while (pending && pending.at <= end) {
    const frame = pending;
    pending = null;
    now = frame.at;
    frame.fn(cx);
  }
  now = end;
}

const events = {};
function widget() {
  return new Proxy({}, { get(_, name, view) {
    return (...args) => {
      if (name === "when" && args[0]) args[1](view);
      if (name.startsWith("on_")) events[name] = args.at(-1);
      if (name === "opacity") events.opacity = args[0];
      if (name === "track_scroll") assert.equal(args[0], handle);
      return view;
    };
  } });
}
const FloatingScroll = vm.runInNewContext(source + "\nFloatingScroll", {
  View: class {}, ScrollHandle: { new: () => handle }, Date: { now: () => now },
  div: widget, Scrollbar: { vertical(id) { assert.equal(id, "file-app-list"); return widget(); } },
});
const list = new FloatingScroll(cx);
list.wrap("file-app-list", widget(), 210);
assert.equal(events.opacity, 0, "native track stays invisible");
events.on_scroll_wheel({}, cx);
advance(20);
assert(!list.thumb.mark.height, "short lists need no thumb");
content = 600;
events.on_scroll_wheel({}, cx);
events.on_scroll_wheel({}, cx);
advance(20);
assert.equal(list.thumb.mark.top, 2);
assert(!list.thumb.mark.wide);
y = 390;
advance(20);
assert.equal(list.thumb.mark.top + list.thumb.mark.height, 208);
events.on_hover(true, cx);
advance(20);
assert(list.thumb.mark.wide);
events.on_mouse_down({}, cx);
events.on_hover(false, cx);
advance(900);
assert(list.thumb.mark.wide, "drag continues outside the gutter");
events.on_window_mouse_up({}, cx);
advance(800);
assert(!list.thumb.mark.height && !pending, "idle lists stop repainting");
events.on_scroll_wheel({}, cx);
list.reset();
assert.equal(y, 0);
assert(!pending);
console.log("PASS Files floating thumb, invisible track, drag, idle and reset");
