import { View, div } from "gpui-kit";
import { ScrollHandle, Scrollbar } from "gpui-base";
import { theme } from "herdr";

// Updating this child leaves the file tree, popup and Markdown content intact.
class Thumb extends View {
  init() {
    this.mark = {};
    this.last = { top: 0, height: 0, wide: false };
  }
  update(mark) {
    this.mark = mark;
    if (mark?.height) this.last = mark;
  }
  render() {
    const visible = Boolean(this.mark?.height);
    const { top = 0, height = 0, wide = false } = visible ? this.mark : this.last;
    return div().size_full().relative().child(div().id("thumb")
      .absolute().top(top).right(2).h(height).rounded(4).bg(theme().muted)
      .w(wide ? 5 : 3).opacity(visible ? (wide ? 0.76 : 0.48) : 0)
      .transition("width", 100).transition("opacity", 140));
  }
}

export class FloatingScroll {
  constructor(cx) {
    this.handle = ScrollHandle.new();
    this.thumb = cx.new(Thumb);
  }

  reset() {
    this.timer?.cancel();
    this.timer = null;
    this.hover = this.drag = false;
    this.until = 0;
    this.handle.scroll_to_item(0);
    this.paint(null);
  }

  paint(mark) {
    if (mark?.top === this.mark?.top && mark?.height === this.mark?.height && mark?.wide === this.mark?.wide) return;
    this.mark = mark;
    this.thumb.set_props(mark || {});
  }

  track(cx) {
    this.until = Date.now() + 650;
    if (this.timer) return;
    const measure = cx => {
      this.timer = null;
      const view = this.handle.viewport_size().height;
      const content = this.handle.content_size().height;
      const wide = this.hover || this.drag;
      if (view < 24 || content <= view + 1 || (!wide && Date.now() >= this.until)) {
        this.paint(null);
        return;
      }
      const height = Math.round(Math.min(view - 4, Math.max(24, (view - 4) * view / content)));
      const progress = Math.min(1, Math.max(0, this.handle.offset().y / (content - view)));
      const top = 2 + Math.round((view - 4 - height) * progress);
      this.paint({ top, height, wide });
      if (this.drag || Date.now() < this.until) {
        this.timer = cx.timer.after(this.drag || Date.now() + 500 < this.until ? 16 : 80, measure);
      }
    };
    this.timer = cx.timer.after(12, measure);
  }

  wrap(id, list, height) {
    return div().id(id + "-frame").relative().min_h(0).min_w(0).overflow_hidden()
      .when(!!height, e => e.h(height).flex_none()).when(!height, e => e.flex_1())
      .on_scroll_wheel((_, cx) => this.track(cx))
      .child(list.id(id).absolute().inset_0().overflow_y_scroll().track_scroll(this.handle))
      .child(div().absolute().top(0).bottom(0).right(0).w(9).child(this.thumb))
      // Keep the native drag target, but never paint the system track.
      .child(div().id(id + "-drag").absolute().top(0).bottom(0).right(0).w(9)
        .on_hover((over, cx) => { this.hover = over; this.track(cx); })
        .on_mouse_down("left", (_, cx) => { this.drag = true; this.track(cx); })
        .on_window_mouse_up("left", (_, cx) => { if (this.drag) { this.drag = false; this.track(cx); } })
        .child(div().size_full().opacity(0).child(Scrollbar.vertical(id).mode("always").absolute().inset_0())));
  }
}
