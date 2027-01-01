import { div, svg, image } from "gpui-kit";
import { h_flex, v_flex, Editor, EditorState, TextView, Popover } from "gpui-base";
import { readTextFile, writeTextFile, theme, settings, window, layout } from "herdr";
import { canOpen, desktop, desktopProfile, documentType } from "./desktop.js";
import { applications } from "./applications.js";
import { confirmPreview, folderOf, follow, isPicture, previewFile } from "./resources.js";
import { loadAsset, markdownParts, removeAsset } from "./media.js";

const LIMIT = 400000;
const LANG = { ts: "js", tsx: "js", mts: "js", cts: "js", jsx: "js", mjs: "js", toml: "yaml",
  jsonc: "json", svelte: "html", vue: "html", svg: "xml", md: "markdown", mdx: "markdown" };
const glyph = (name, size = 15) => svg("mods/herdr-git-workspace-files/" + name + ".svg").size(size).flex_none();
const spacer = () => div().flex_1().min_w(0);
const wrapKey = "files.softWrap";

function findPanelWidth(node) {
  if (node?.id === "panel") return node.size?.px;
  for (const child of node?.children ?? []) {
    const found = findPanelWidth(child);
    if (found !== undefined) return found;
  }
  return undefined;
}

function action(id, hint, icon, click, { label, primary, selected, danger } = {}) {
  const t = theme();
  return h_flex().id("file-" + id).h(24).px(label ? 9 : 6).gap(5).flex_none().rounded(6)
    .items_center().justify_center().text_size(12).font_medium().tooltip(hint).accessibility_label(hint)
    .text_color(!click ? t.dim : primary ? t.solid_foreground : danger ? t.ansi1 : selected ? t.accent : t.muted)
    .when(primary && !!click, e => e.bg(t.solid))
    .when(!!selected, e => e.bg(t.selected))
    .when(!!click, e => e.cursor_pointer().hover(s => primary ? s.opacity(0.86) : s.bg(t.hover).text_color(t.foreground))
      .active(s => s.opacity(0.65)).on_click((_, cx) => click(cx)))
    .when(!!icon, e => e.child(glyph(icon, label ? 14 : 15)))
    .when(!!label, e => e.child(label));
}

export class FileView {
  constructor(path, on, back, scroll, detached = false, width) {
    this.path = path;
    this.on = on;
    this.back = back;
    this.scroll = scroll;
    this.detached = detached;
    const initial = typeof width === "number" && width > 0 ? width
      : detached ? 680
      : typeof layout === "function" ? findPanelWidth(layout()) : undefined;
    this.width = initial > 0 ? initial : 368;
    this.name = path.split(/[\\/]/).pop();
    this.ext = this.name.includes(".") ? this.name.split(".").pop().toLowerCase() : "";
    this.type = documentType(this.ext);
    this.picture = isPicture(path);
    this.html = /^(htm|html)$/.test(this.ext);
    this.scale = 1;
    this.markdown = /^(md|markdown|mdx|mdown|mkd)$/.test(this.ext);
    this.wrap = localStorage.getItem(wrapKey) !== "false";
    if (!on) this.tools = desktopProfile(window()?.platform, settings()?.wsl);
  }

  load(cx) {
    if (this.tools && this.tools.preview === undefined) cx.spawn(async cx => {
      await this.tools.detect();
      if (!this.closed && this.tools.preview) cx.notify();
    });
    if (this.tools && canOpen(this.path)) cx.spawn(async cx => {
      try { this.apps = await applications(this.path, this.tools.platform); }
      catch { this.apps = { choices: [], chooser: this.tools.platform === "macos" }; }
      if (!this.closed) cx.notify();
    });
    if (this.type && !this.picture) return;
    cx.timer.after(150, cx => {
      if (!this.closed && this.base === undefined && !this.asset && !this.mediaError && !this.unavailable) { this.loading = true; cx.notify(); }
    });
    if (this.picture && this.ext !== "svg") return this.refreshMedia(cx);
    cx.spawn(async cx => {
      try {
        const text = await readTextFile(this.path, { on: this.on });
        if (this.closed) return;
        if (text === null) this.unavailable = "File no longer available";
        else if (text.includes("\0")) this.type = "Binary file";
        else { this.openText(text); this.refreshMedia(cx); }
      } catch {
        if (!this.closed) this.type = "Preview unavailable";
      } finally {
        this.loading = false;
        if (!this.closed) cx.notify();
      }
    });
  }

  openText(text) {
    this.truncated = text.length > LIMIT;
    this.base = this.truncated ? text.slice(0, LIMIT) : text;
    this.canEdit = !this.detached && !this.on && !this.truncated;
    this.snapshot = this.base;
    if (this.truncated) this.markdown = this.picture = this.html = false;
    if (!this.markdown && !this.picture && !this.html) this.reader = this.editor(this.snapshot, true);
  }

  clearMedia() {
    this.generation = (this.generation || 0) + 1;
    const paths = [this.asset, ...(this.parts || []).map(p => p.asset)];
    this.parts = this.asset = this.mediaError = null;
    return Promise.all(paths.filter(Boolean).map(removeAsset));
  }

  refreshMedia(cx) {
    if (!this.picture && !this.markdown) return;
    this.clearMedia();
    const generation = this.generation;
    const current = () => !this.closed && this.generation === generation;
    if (this.markdown) this.parts = markdownParts(this.snapshot, this.path, this.on);
    const queue = this.picture ? [this] : this.parts.filter(p => p.path);
    if (!queue.length) return;
    cx.spawn(async cx => {
      for (const item of queue) {
        if (!current()) return;
        try {
          const asset = await loadAsset(item.path, this.on, item === this ? this.snapshot : undefined);
          if (!current()) return removeAsset(asset);
          item.asset = asset;
        } catch (e) {
          if (!current()) return;
          item.mediaError = e.message || "Preview unavailable";
        }
        this.loading = false;
        cx.notify();
      }
    });
  }

  editor(value, readonly) {
    const t = theme(), font = settings();
    return EditorState.new({ language: this.markdown ? "markdown" : LANG[this.ext] ?? this.ext,
      value, readonly, soft_wrap: this.wrap, font_family: font.font_family, font_size: font.font_size,
      syntax: { keyword: t.ansi5, string: t.ansi2, comment: t.dim, function: t.ansi4,
        type: t.ansi3, number: t.ansi1, constant: t.ansi6 } });
  }

  // Keep the editable state alive across previews to preserve undo and selection.
  mode(edit, cx) {
    if (edit === !!this.editing) return;
    if (edit && !this.canEdit && !this.markdown && !this.picture && !this.html) return;
    this.confirm = false;
    if (edit) {
      if (!this.source) {
        this.source = this.editor(this.base, !this.canEdit);
        if (this.reader) this.source.set_selected_range(this.reader.selected_range());
        if (this.canEdit) this.source.on("change", (_, cx) => {
          this.dirty = this.contents() !== this.base;
          this.saved = false;
          cx.notify();
        });
      }
      if (this.canEdit) this.source.focus();
    } else {
      this.source.blur();
      const next = this.contents(), changed = this.snapshot !== next;
      this.snapshot = next;
      if (changed) this.refreshMedia(cx);
      if (this.reader) {
        if (this.reader.value() !== this.snapshot) this.reader.set_value(this.snapshot);
        this.reader.set_selected_range(this.source.selected_range());
      }
    }
    this.editing = edit;
    cx.notify();
  }

  contents() {
    const text = this.source.value();
    // Keep the original line ending convention if the editor uses LF internally.
    return this.base.includes("\r\n") && !/(^|[^\r])\n/.test(this.base) ? text.replace(/\r?\n/g, "\r\n") : text;
  }

  toggleWrap(cx) {
    this.wrap = !this.wrap;
    this.reader?.set_soft_wrap(this.wrap);
    this.source?.set_soft_wrap(this.wrap);
    localStorage.setItem(wrapKey, String(this.wrap));
    cx.notify();
  }

  save(cx, leave = false) {
    if (!this.canEdit || !this.dirty || this.saving || this.closed) return;
    const value = this.contents(), expected = this.base;
    this.saving = true;
    this.confirm = false;
    this.error = null;
    cx.notify();
    cx.spawn(async cx => {
      try {
        await writeTextFile(this.path, value, expected);
        if (this.closed) return;
        this.base = value;
        this.dirty = this.contents() !== value;
        this.saved = !this.dirty;
        if (leave && !this.dirty) this.back(cx);
      } catch {
        this.error = "Could not save. The file may have changed or be read-only. Your edits are still here.";
      } finally {
        this.saving = false;
        if (!this.closed) cx.notify();
      }
    });
  }

  exit(cx) {
    if (this.saving) return;
    if (!this.dirty) return this.back(cx);
    this.confirm = true;
    cx.notify();
  }

  dispose() {
    this.closed = true;
    this.reader?.release();
    this.source?.release();
    return this.clearMedia();
  }

  launch(kind, cx, app) {
    if (this.on || this.closed || this.pending === kind) return;
    this.error = null;
    this.pending = kind;
    cx.notify();
    cx.spawn(async cx => {
      try { await desktop(kind, this.path, this.tools, app); }
      catch (e) { this.error = String(e).replace(/^Error: /, ""); }
      finally {
        if (this.pending === kind) this.pending = null;
        if (!this.closed) cx.notify();
      }
    });
  }

  openButton(t, compact) {
    const apps = this.apps;
    const label = apps?.name || "Default app";
    const hint = apps?.name ? "Open with " + label + " (default)" : "Open in default app";
    const primary = !compact && !this.tools.preview;
    const height = compact ? 24 : 28;
    const main = h_flex().id("file-open").h(height).px(compact ? 6 : 10).gap(6).items_center().rounded(6)
      .cursor_pointer().tooltip(hint).accessibility_label(hint).hover(s => s.bg(primary ? t.hover : t.selected).text_color(t.foreground))
      .active(s => s.opacity(0.65)).on_click((_, cx) => this.launch("open", cx))
      .child(glyph("external-link", 14))
      .when(!compact || this.width >= 350, e => e.child(div().max_w(compact ? 90 : 148).truncate()
        .text_size(12).font_medium().child(compact ? label : "Open · " + label)));
    const split = h_flex().flex_none().items_center().rounded(7)
      .text_color(primary ? t.solid_foreground : t.muted)
      .when(primary, e => e.bg(t.solid)).when(!primary, e => e.bg(t.raised)).child(main);
    if (!apps || (!apps.choices.length && !apps.chooser)) return split;
    const choices = [{ name: apps.name ? label + " (default)" : label, default: true }, ...apps.choices];
    const trigger = h_flex().id("file-open-menu").h(height).w(23).items_center().justify_center().rounded(6)
      .cursor_pointer().accessibility_label("Open with").tooltip("Open with…")
      .hover(s => s.bg(t.hover).text_color(t.foreground)).child(glyph("chevron-down", 12));
    const menu = v_flex().w(226).p(5).rounded(9).bg(t.popover).border_1().border_color(t.border).shadow_lg()
      .child(div().px(8).py(4).text_size(11.5).text_color(t.muted).child("Open with"))
      .child(this.scroll.apps.wrap("file-app-list", v_flex()
        .children(choices.map((item, i) => h_flex().id("file-app-" + i).flex_none().h(30).px(8).gap(6)
          .rounded(5).items_center().text_size(12.5).text_color(t.foreground).cursor_pointer()
          .when(!!item.path, e => e.tooltip(item.path))
          .hover(s => s.bg(t.hover)).on_click((_, cx) => {
            this.menu = false;
            this.scroll.apps.reset();
            this.launch(item.default ? "open" : "choose", cx, item.path);
            cx.notify();
          })
          .child(div().flex_1().min_w(0).truncate().child(item.name))
          .when(!!item.default, e => e.child(svg("mods/workspace-chrome/check.svg").size(14).text_color(t.accent))))),
        Math.min(choices.length * 30, 210)))
      .when(apps.chooser, e => e
        .child(div().h(1).my(4).bg(t.border))
        .child(h_flex().id("file-app-other").h(30).px(8).items_center().rounded(5).cursor_pointer()
          .text_color(t.foreground).text_size(12.5).hover(s => s.bg(t.hover))
          .on_click((_, cx) => { this.menu = false; this.scroll.apps.reset(); this.launch("choose", cx); cx.notify(); })
          .child("Choose another app…")));
    return split.child(div().w(1).h(14).bg(primary ? t.solid_foreground : t.muted).opacity(0.3))
      .child(Popover.new("file-open-with").anchor("top_right").open(!!this.menu)
        .on_open_change((open, cx) => { this.menu = open; this.scroll.apps.reset(); cx.notify(); }).trigger(trigger).content(menu));
  }

  header(t) {
    const preview = this.tools?.preview;
    return h_flex().h(32).px(14).gap(4).flex_none().items_center().text_size(12.5)
      .child(action("back", this.detached ? "Close preview" : "Back to files", "arrow-left", this.saving ? null : cx => this.exit(cx)))
      .child(div().id("file-name").min_w(0).truncate().font_medium().text_size(12.5)
        .tooltip(this.path + " · Click to copy path").cursor_pointer()
        .on_click((_, cx) => {
          cx.write_to_clipboard(this.path);
          this.copied = true; cx.notify();
          cx.timer.after(1200, cx => { this.copied = false; if (!this.closed) cx.notify(); });
        }).child(this.copied ? "Path copied" : this.name))
      .when(!!this.dirty, e => e.child(div().id("file-dirty").size(6).flex_none().rounded_full().bg(t.accent).tooltip("Unsaved changes")))
      .child(spacer())
      .when(!!this.on, e => e.child(div().text_size(11).max_w(this.detached ? 260 : 120).truncate()
        .tooltip(this.on).text_color(t.dim).child((this.detached ? this.on : "SSH") + " · Read only")))
      .when(!this.on, e => e
        .when(!!preview && (!this.type || this.picture), row => row.child(action("look", "Preview saved file with " + preview.name,
          "quick-look", this.pending === "look" ? null : cx => this.launch("look", cx))))
        .child(action("folder", this.tools.folder, "folder-open", cx => this.launch("folder", cx)))
        .when((!this.type || this.picture) && canOpen(this.path), row => row.child(this.openButton(t, true))));
  }

  toolbar(t) {
    const editing = !!this.editing;
    const segment = (id, label, icon, selected) => h_flex().id("file-" + id).w(76).h(24).gap(5)
      .items_center().justify_center().rounded(5).text_size(12).font_medium()
      .text_color(selected ? t.foreground : t.muted).accessibility_label(label)
      .when(!selected, e => e.cursor_pointer().hover(s => s.text_color(t.foreground))
        .on_click((_, cx) => this.mode(!editing, cx)))
      .child(glyph(icon, 14)).child(label);
    const canSwitch = this.canEdit || this.markdown || this.picture || this.html;
    return h_flex().h(38).px(7).pb(5).gap(3).items_center().flex_none().border_b(1).border_color(t.border)
      .when(canSwitch, e => e.child(h_flex().relative().p(2).rounded(7).bg(t.raised).flex_none()
        .child(div().id("file-mode").absolute().top(2).left(editing ? 78 : 2).w(76).h(24)
          .transition("left", { duration: 145, easing: "ease-out" }).rounded(5).bg(t.selected))
        .child(segment("preview", "Preview", "eye", !editing))
        .child(segment("edit", this.canEdit ? "Edit" : "Source", this.canEdit ? "pencil" : "code", editing))))
      .when(!canSwitch, e => e.child(div().text_color(t.muted).text_size(12).child(this.truncated ? "Truncated · Read only" : "Preview")))
      .child(spacer())
      .when(this.html && !editing, e => e.child(action("browser", this.dirty ? "Save before opening in browser" : "Preview saved HTML in browser", "globe",
        this.dirty ? null : () => confirmPreview({ html: this.path, on: this.on }), { label: this.width >= 350 ? "Browser" : null })))
      .when((!this.markdown && !this.picture && !this.html) || editing, e => e.child(action("wrap", (this.wrap ? "Disable" : "Enable") + " word wrap · Alt+Z",
        "wrap-text", cx => this.toggleWrap(cx), { selected: this.wrap })))
      .when(this.canEdit && (editing || !!this.dirty), e => e.child(action("save",
        this.saving ? "Saving…" : this.saved ? "Saved" : "Save · " + this.tools.shortcut,
        this.saving || this.saved ? null : "save", this.dirty && !this.saving ? cx => this.save(cx) : null,
        { primary: this.dirty, label: this.saving ? "Saving…" : this.saved ? "Saved" : "Save" })));
  }

  fallback(t) {
    const preview = this.tools?.preview;
    return v_flex().flex_1().min_h(0).items_center().justify_center().gap(10).px(12)
      .child(div().text_color(t.dim).child(glyph("file", 32)))
      .child(div().font_medium().child(this.unavailable || this.type))
      .when(!!this.on && !this.unavailable, e => e.child(div().text_color(t.muted).text_size(12).child("Click the file name to copy its remote path.")))
      .when(!this.unavailable && !this.on, e => e.child(v_flex().h(66).gap(10).items_center()
        .when(!!preview, row => row.child(action("quick-look", "Preview with " + preview.name, "quick-look",
          this.pending === "look" ? null : cx => this.launch("look", cx), { label: "Quick preview", primary: true })))
        .when(canOpen(this.path), row => row.child(this.openButton(t, false)))));
  }

  pictureView(t) {
    if (!this.asset) return v_flex().flex_1().items_center().justify_center().gap(10).px(14)
      .text_size(12).text_color(t.muted).child(this.mediaError || (this.loading ? "Loading image…" : ""))
      .when(!!this.mediaError, el => el.child(action("retry", "Retry preview", null,
        cx => { this.refreshMedia(cx); cx.notify(); }, { label: "Retry" })));
    const scale = n => cx => { this.scale = n; cx.notify(); };
    const hasCanvas = this.canvas?.w > 0 && this.canvas?.h > 0;
    const content = hasCanvas
      ? div().w(Math.max(1, this.canvas.w * this.scale)).h(Math.max(1, this.canvas.h * this.scale)).flex_none()
      : div().size_full();
    return v_flex().flex_1().min_h(0).min_w(0).gap(6).px(10).py(8)
      .child(div().id("picture-frame").flex_1().min_h(0).min_w(0).relative().rounded(8)
        .bg(this.contrast ? t.foreground : t.raised).overflow_hidden().on_size_change(({width, height}, cx) => {
          const z = settings().zoom || 1, lw = width / z, lh = height / z, w = Math.floor(lw), h = Math.floor(lh);
          if (!(w > 0 && h > 0)) return;
          if (this.canvas && Math.abs(lw - this.canvas.lw) < 1 && Math.abs(lh - this.canvas.lh) < 1) return;
          if (w !== this.canvas?.w || h !== this.canvas?.h) { this.canvas = { w, h, lw, lh }; cx.notify(); }
        })
        .child(div().id("picture-scroll").absolute().inset_0().overflow_scroll()
          .child(content.child(image(this.asset).size_full()))))
      .child(h_flex().h(28).flex_none().items_center().gap(3).text_color(t.muted).text_size(11.5)
        .child(div().pl(5).child(this.ext.toUpperCase()))
        .child(action("contrast", "Toggle image background", null,
          cx => { this.contrast = !this.contrast; cx.notify(); }, { label: "◐", selected: this.contrast }))
        .child(spacer())
        .child(action("minus", "Zoom out", null, this.scale > 1 ? scale(this.scale / 2) : null, { label: "−" }))
        .child(action("fit", "Fit to panel", null, scale(1), { label: this.scale === 1 ? "Fit" : this.scale + "×" }))
        .child(action("plus", "Zoom in", null, this.scale < 8 ? scale(this.scale * 2) : null, { label: "+" }))
        .child(spacer())
        .when(!this.detached, el => el.child(action("expand", "Expand saved image", "expand",
          this.dirty ? null : () => previewFile(this)))));
  }

  document(t) {
    const onLink = (url, cx) => {
      try { follow(url, { cwd: folderOf(this.path), on: this.on }, cx); }
      catch { this.error = "Cannot open this link."; cx.notify(); }
    };
    const text = (id, value) => (this.html ? TextView.html(id, value) : TextView.markdown(id, value).raw_html(false))
      .selectable(true).scrollable(false).on_link_click(onLink).w_full().min_w(0).flex_none().text_size(14);
    const blocks = this.parts || [{ text: this.snapshot }];
    return this.scroll.markdown.wrap("file-markdown", v_flex().p(14).gap(9)
      .when(this.html, el => el.child(div().text_size(11.5).text_color(t.muted).child("Reader view · Open in browser for CSS and scripts")))
      .children(blocks.map((part, i) => part.path
        ? v_flex().id("picture-" + i).w_full().flex_none().rounded(7).overflow_hidden()
          .bg(t.raised).cursor_pointer().tooltip(part.mediaError || part.label).accessibility_label(part.label)
          .on_click(() => previewFile({ path: part.path, on: this.on }))
          .when(!part.mediaError, el => el.h(Math.min(340, Math.max(120, (this.width || 320) * 0.56))))
          .when(!!part.asset, el => el.child(image(part.asset).size_full()))
          .when(!part.asset, el => el.p(10).justify_center().items_center().text_size(12).text_color(t.muted).child(part.label))
        : text("file-document-" + i, part.text))));
  }

  body(t) {
    if (!this.unavailable && this.picture && !this.editing && (this.ext !== "svg" || this.base !== undefined)) return this.pictureView(t);
    if (this.unavailable || this.type) return this.fallback(t);
    if (this.base === undefined) return div().flex_1().p(12).text_color(t.dim).child(this.loading ? "Loading file…" : "");
    if ((this.markdown || this.html) && !this.editing) return this.document(t);
    const font = settings();
    return Editor.new(this.editing ? this.source : this.reader).font_family(font.font_family)
      .text_size(font.font_size).flex_1().min_h(0).min_w(0);
  }

  render(t) {
    const reserveToolbar = this.base === undefined && !this.unavailable && !this.type;
    return v_flex().id("file-document-view").flex_1().min_h(0).min_w(0).overflow_hidden()
      .on_size_change(({width}, cx) => {
        const next = width / (settings().zoom || 1);
        if (Math.abs(next - (this.width ?? 0)) >= 0.5) { this.width = next; cx.notify(); }
      })
      .on_key_down((e, cx) => {
        if (e.keystroke === "cmd-s" || e.keystroke === "ctrl-s") {
          cx.stop_propagation(); this.save(cx);
        } else if (e.keystroke === "alt-z" && (this.editing || this.reader)) {
          cx.stop_propagation(); this.toggleWrap(cx);
        } else if (e.key === "escape" && this.confirm) {
          cx.stop_propagation(); this.confirm = false; cx.notify();
        }
      })
      .child(this.header(t))
      .when(this.base !== undefined, e => e.child(this.toolbar(t)))
      .when(reserveToolbar, e => e.child(h_flex().h(38).px(7).pb(5).gap(3).items_center().flex_none().border_b(1).border_color(t.border)))
      .when(!!this.error, e => e.child(div().flex_none().px(10).py(6).text_size(12).text_color(t.blocked).child(this.error)))
      .when(!!this.confirm, e => e.child(v_flex().flex_none().gap(5).p(9).bg(t.raised)
        .child(div().font_medium().child("Save changes before leaving?"))
        .child(h_flex().gap(4)
          .child(action("cancel", "Keep editing", null, cx => { this.confirm = false; cx.notify(); }, { label: "Cancel" }))
          .child(spacer())
          .child(action("discard", "Discard changes", null, cx => this.back(cx), { label: "Discard", danger: true }))
          .child(action("save-close", "Save and return to files", null, cx => this.save(cx, true), { label: "Save", primary: true })))))
      .child(this.body(t));
  }
}
