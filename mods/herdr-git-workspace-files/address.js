import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { closeOverlay, props, theme } from "herdr";
import { folderOf } from "./resources.js";
import { cancelOpening, openWeb } from "./web.js";

export class PreviewConfirmation {
  constructor(resource) {
    this.resource = resource;
    this.overlay = props()?.overlay;
  }

  close() { return cancelOpening(this); }

  submit(cx) {
    if (this.busy) return;
    this.busy = true;
    this.error = "";
    cx.notify();
    cx.spawn(async cx => {
      try {
        await openWeb(this.resource, cx, this);
        closeOverlay(this.overlay);
      } catch (e) {
        this.error = e.message || "Could not open this preview.";
        this.busy = false;
        cx.notify();
      }
    });
  }

  render() {
    const t = theme(), { on, html, url } = this.resource;
    const target = html ? folderOf(html) : url;
    return v_flex().size_full().rounded(8).bg(t.popover).text_color(t.foreground).p(16).gap(9).text_size(13)
      .child(h_flex().items_center().gap(8)
        .child(div().font_semibold().text_size(15).child(html ? "Preview HTML" : "Forward and open"))
        .child(div().flex_1().min_w(0).text_right().truncate().text_color(t.muted).child(on ? "SSH · " + on : "Local")))
      .child(div().truncate().tooltip(target).font_medium().child(target))
      .child(div().flex_1().text_size(12).text_color(this.error ? t.blocked : t.muted)
        .child(this.error || (html ? "Serve this folder and its subfolders on loopback with miniserve? Only preview trusted content." :
          "Forward this port over SSH and open the page in your local browser?")))
      .child(h_flex().justify_end().items_center().gap(8)
        .child(h_flex().id("cancel").h(29).px(12).items_center().rounded(6).text_color(t.muted)
          .cursor_pointer().hover(s => s.bg(t.hover)).on_click(() => closeOverlay(this.overlay)).child("Cancel"))
        .child(h_flex().id("confirm").h(29).px(12).items_center().rounded(6).font_medium()
          .bg(t.solid).text_color(t.solid_foreground)
          .when(!this.busy, b => b.cursor_pointer().hover(s => s.opacity(0.85)).on_click((_, cx) => this.submit(cx)))
          .child(this.busy ? "Opening…" : html ? "Serve & open" : "Open")));
  }
}
