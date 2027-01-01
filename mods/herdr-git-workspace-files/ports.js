import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Input, InputState } from "gpui-base";
import { checking, closeOverlay, openOverlay, props, settings, theme, window } from "herdr";
import { discover } from "./listeners.js";
import { activePreviews, cancelOpening, checkWebsite, forwardPort, localAddress, matchesPort, refreshForwards, stopPreview } from "./web.js";
import { FloatingScroll } from "./scroll.js";

export function openPorts(root, on) {
  openOverlay({ mod: "herdr-git-workspace-files", kind: "dialog", width: 840, height: on ? 554 : 468, props: { ports: { root, on } } });
}

const icon = (name, size = 15) => svg("mods/" + (["refresh", "copy", "external-link", "pencil"].includes(name)
  ? "herdr-git-workspace-files/" : "workspace-chrome/") + name + ".svg").size(size).flex_none();

function control(id, glyph, label, click, t) {
  return h_flex().id(id).size(28).rounded(7).items_center().justify_center().flex_none()
    .text_color(glyph === "check" ? t.ansi2 : t.muted)
    .tooltip(label).accessibility_label(label).cursor_pointer().hover(s => s.bg(t.selected).text_color(t.foreground))
    .active(s => s.opacity(0.65)).on_click((_, cx) => click(cx))
    .child(glyph === "spinner" ? icon(glyph).spin(850) : icon(glyph));
}

const mono = () => div().font_family(settings().font_family || "Menlo").text_size(12);
const protocolFor = row => row.session?.protocol || (row.port === 443 ? "https:" : "http:");
const parsePort = value => /^\d{1,5}$/.test(value.trim()) ? Number(value.trim()) : 0;

export function portRows({ on, root }, detected, previews) {
  const forwards = previews.filter(s => !s.folder && s.on === on);
  const rows = detected.filter(p => !previews.some(s => s.folder && s.port === p.port && p.name === "miniserve"))
    .map(p => ({ ...p, session: forwards.find(s => matchesPort(s, p)) }));
  for (const session of forwards) {
    if (session.root === root && !rows.some(row => row.session === session)) {
      rows.push({ port: session.port, session, host: session.host });
    }
  }
  return rows;
}

// A terminal link may have no discoverable project listener. Keep those
// forwards and temporary HTML servers reachable without inflating project counts.
export function otherPreviews(rows, previews) {
  return previews.filter(s => s.folder || (!s.root && !rows.some(row => row.session === s)));
}

export class Ports {
  constructor(origin, cx) {
    this.origin = origin;
    this.overlay = props()?.overlay;
    this.scroll = new FloatingScroll(cx);
    this.detected = [];
    this.checks = new WeakMap();
    if (origin.on) {
      this.input = InputState.new({ placeholder: "e.g. 5173" });
      this.local = InputState.new({ placeholder: "Auto" });
      for (const field of [this.input, this.local]) {
        field.on("submit", (_, cx) => this.forward(cx));
        field.on("change", (_, cx) => { this.error = ""; cx.notify(); });
        field.on("focus", (_, cx) => { this.focused = field; cx.notify(); });
        field.on("blur", (_, cx) => { if (this.focused === field) this.focused = null; cx.notify(); });
      }
    }
    if (checking()) return;
    this.delay = cx.timer.after(160, cx => { if (!this.loaded) { this.slow = true; cx.notify(); } });
    this.refresh(cx);
    this.poll = cx.timer.every(6000, cx => {
      const win = window();
      if (win?.active !== false && win?.visible !== false) this.refresh(cx);
    });
  }

  close() {
    this.poll?.cancel();
    this.delay?.cancel();
    this.resetCopy?.cancel();
    return cancelOpening(this);
  }

  refresh(cx, manual = false) {
    if (this.loading || this.pending) return;
    this.loading = true;
    this.refreshing = manual;
    if (manual) cx.notify();
    cx.spawn(async cx => {
      try {
        const [ports] = await Promise.all([discover(this.origin), refreshForwards(this.origin.on)]);
        this.detected = ports;
        this.warning = "";
      } catch (e) {
        this.detected = [];
        this.warning = e.message || "Could not read listening ports.";
      } finally {
        this.slow = false;
        this.loaded = true;
        this.loading = false;
        this.refreshing = false;
        cx.notify();
      }
    });
  }

  edit(row, cx) {
    if (this.pending) return;
    this.input.set_value(row ? String(row.port) : "");
    this.local.set_value(row?.session ? String(row.session.local) : "");
    this.protocol = row ? protocolFor(row) : null;
    this.error = "";
    if (row) this.local.focus();
    cx.notify();
  }

  check(row, cx) {
    const { session } = row;
    if (this.checks.get(session)?.busy) return;
    this.checks.set(session, { busy: true });
    cx.notify();
    cx.spawn(async cx => {
      try {
        const status = await checkWebsite(session, protocolFor(row));
        this.checks.set(session, { status });
      } catch (e) { this.checks.set(session, { error: e.message || "Check failed." }); }
      cx.notify();
    });
  }

  forward(cx, row) {
    if (this.pending) return;
    const port = row?.port ?? parsePort(this.input.value());
    const fromEditor = !row || (!row.session && parsePort(this.input.value()) === port);
    const value = fromEditor ? this.local.value().trim() : "";
    const local = value ? parsePort(value) : undefined;
    const target = row || portRows(this.origin, this.detected, activePreviews(this.origin.on)).find(r => r.port === port);
    const host = target?.host;
    const protocol = (fromEditor && this.protocol) || protocolFor(target || { port });
    if (value && (!local || local > 65535)) {
      this.error = "Enter a local port from 1 to 65535.";
      cx.notify();
      return;
    }
    if (host === null || !port || port > 65535) {
      this.error = host === null ? "This service does not listen on loopback." : "Enter a port from 1 to 65535.";
      cx.notify();
      return;
    }
    this.pending = port;
    this.error = "";
    cx.notify();
    cx.spawn(async cx => {
      try {
        if (row?.session) await stopPreview(row.session);
        else {
          const session = await forwardPort({ ...this.origin, port, host, local }, cx, this);
          session.protocol = protocol;
          this.checks.delete(session);
        }
        if (parsePort(this.input.value()) === port && (row?.session || value === this.local.value().trim())) {
          this.input.set_value("");
          this.local.set_value("");
          this.protocol = null;
        }
      } catch (e) { this.error = e.message || "Forwarding failed."; }
      finally { this.pending = null; cx.notify(); }
    });
  }

  copy(cx, address) {
    cx.write_to_clipboard(address);
    this.copied = address;
    cx.notify();
    this.resetCopy?.cancel();
    this.resetCopy = cx.timer.after(1400, cx => { this.copied = null; cx.notify(); });
  }

  row(row, t, widths) {
    const { port, host, name, pid, pids, session } = row;
    const { remote, small, first, address, actions } = widths;
    const busy = this.pending === port, editing = this.input && parsePort(this.input.value()) === port;
    const endpoint = session ? localAddress(session) : !remote && host ? host + ":" + port : "";
    const url = protocolFor(row) + "//" + endpoint;
    const id = (pid ? "service-" : "manual-") + port;
    const check = session && this.checks.get(session);
    const details = pid ? name + " · PID " + [...(pids || [pid])].join(", ") + " · " + row.bind : "No matching project listener";
    const status = check?.error || (check?.status ? "HTTP " + check.status + "  ·  HEAD /" : "");
    const statusColor = check?.error || check?.status >= 400 ? t.blocked : t.ansi2;
    return h_flex().id(id).h(54).flex_none().items_center().px(12).rounded(8)
      .when(!!editing, el => el.bg(t.accent + "14")).when(!editing, el => el.hover(s => s.bg(t.hover)))
      .child(h_flex().w(first).flex_none().gap(11).items_center()
        .child(div().id(id + "-dot").size(7).rounded_full().bg(check?.error ? t.blocked : endpoint ? t.ansi2 : t.dim)
          .tooltip(session ? "SSH tunnel active" : endpoint ? "Listening locally" : "Not forwarded")
          .opacity(endpoint ? 1 : 0.55).transition("opacity", 140))
        .child(mono().text_size(14).font_semibold().child(String(port))))
      .child(v_flex().flex_1().min_w(0).pr(10).gap(2).tooltip(details)
        .child(div().truncate().font_medium().text_size(13.5).child(name || "Manual"))
        .when(!!pid, el => el.child(div().text_size(11.5).text_color(t.muted).truncate()
          .child("PID " + pid + (pids?.size > 1 ? " +" + (pids.size - 1) : "")))))
      .child(h_flex().w(address).flex_none().items_center().pr(8).gap(4)
        .when(!endpoint, el => el.child(div().text_color(t.dim).child(host ? "—" : "Interface only")))
        .when(!!endpoint, el => el
          .child(v_flex().flex_1().min_w(0).gap(2)
            .child(h_flex().id(id + "-open").items_center().gap(6).cursor_pointer().tooltip("Open " + url)
              .accessibility_label("Open " + url).hover(s => s.text_color(t.accent)).active(s => s.opacity(0.7))
              .on_click((_, cx) => cx.open_url(url))
              .child(mono().text_size(small ? 12 : 12.5).truncate().child(small ? endpoint : url))
              .child(icon("external-link", 13).text_color(t.muted)))
            .when(!!status, line => line.child(div().truncate().tooltip(status).text_color(statusColor).text_size(11.5).child(status))))
          .child(control(id + "-copy", this.copied === endpoint ? "check" : "copy", "Copy local address", cx => this.copy(cx, endpoint), t))))
      .when(remote, el => el.child(h_flex().w(actions).flex_none().items_center().justify_end().gap(small ? 3 : 8)
        .when(!!session, end => end.child(h_flex().id(id + "-check").w(52).h(28).items_center().justify_center()
          .rounded(6).text_color(t.muted).text_size(12.5).font_medium().tooltip("Check " + protocolFor(row).slice(0, -1).toUpperCase() + " response at /")
          .accessibility_label("Check website on port " + port)
          .when(!this.pending && !check?.busy, b => b.cursor_pointer().hover(s => s.bg(t.selected).text_color(t.foreground))
            .on_click((_, cx) => this.check(row, cx)))
          .child(check?.busy ? icon("spinner", 14).spin(850) : "Check")))
        .when(!!host, end => end
          .child(control(id + "-edit", "pencil", "Edit local port and protocol", cx => this.edit(row, cx), t))
          .child(h_flex().id(id + "-action").w(small ? 65 : 78).h(29).rounded(7).justify_center().items_center()
            .font_medium().text_size(12.5).tooltip(session ? "Stop forwarding only" : editing ? "Apply port settings" : "Forward with an automatic local port")
            .accessibility_label((session ? "Stop forwarding port " : "Forward port ") + port)
            .text_color(session ? t.muted : t.accent)
            .when(!this.pending, b => b.cursor_pointer()
              .hover(s => s.bg(session ? t.ansi1 + "19" : t.accent + "1C").text_color(session ? t.ansi1 : t.accent))
              .active(s => s.opacity(0.7)).on_click((_, cx) => this.forward(cx, row)))
            .opacity(this.pending && !busy ? 0.6 : 1).transition("opacity", 120)
            .child(busy ? icon("spinner", 14).spin(850) : session ? "Stop" : "Forward")))));
  }

  previewRow(session, t) {
    const id = "preview-" + session.local;
    const target = session.folder || session.host + ":" + session.port;
    return h_flex().id(id).h(46).px(12).gap(11).items_center().flex_none().rounded(8).hover(s => s.bg(t.hover))
      .child(icon(session.folder ? "file-text" : "server").text_color(t.muted))
      .child(div().flex_1().min_w(0).truncate().tooltip(target).child(target))
      .child(mono().text_color(t.muted).child(localAddress(session)))
      .child(h_flex().id(id + "-stop").h(29).w(78).justify_center().items_center().rounded(7)
        .font_medium().text_size(12.5).text_color(t.muted).accessibility_label("Stop preview " + target)
        .cursor_pointer().hover(s => s.bg(t.ansi1 + "19").text_color(t.ansi1))
        .on_click((_, cx) => cx.spawn(async cx => { await stopPreview(session); cx.notify(); })).child("Stop"));
  }

  editor(t, rows, small) {
    const port = parsePort(this.input.value()), active = rows.find(r => r.port === port);
    const enabled = !!this.input.value().trim() && !this.pending;
    const protocol = this.protocol || protocolFor(active || { port });
    const field = (input, label) => v_flex().flex_1().min_w(0).gap(6)
      .child(div().text_size(12).font_medium().text_color(t.muted).child(label))
      .child(Input.new(input).h(34).px(10).items_center().rounded(7).border_1()
        .border_color(input === this.focused ? t.accent : t.border).bg(t.background).text_color(t.foreground));
    return v_flex().flex_none().px(small ? 14 : 24).py(16).gap(8).border_t(1).border_color(t.border)
      .child(h_flex().gap(small ? 8 : 14).items_end()
        .child(field(this.input, "Remote port"))
        .child(h_flex().h(34).items_center().text_color(t.muted).child("→"))
        .child(field(this.local, "Local port"))
        .child(h_flex().h(34).gap(2).p(3).rounded(8).bg(t.background)
          .children(["http:", "https:"].map(p => h_flex().id("scheme-" + p).w(small ? 49 : 61)
            .items_center().justify_center().rounded(6).font_medium().text_size(12)
            .when(protocol === p, b => b.bg(t.selected))
            .when(protocol !== p, b => b.text_color(t.muted).cursor_pointer().hover(s => s.text_color(t.foreground))
              .on_click((_, cx) => { this.protocol = p; cx.notify(); }))
            .child(p.slice(0, -1).toUpperCase()))))
        .child(h_flex().h(34).items_center().w(28)
          .when(!!this.input.value() || !!this.local.value(), el => el.child(control("clear-port", "x", "Clear", cx => this.edit(null, cx), t))))
        .child(h_flex().id("manual-forward").h(34).w(small ? 78 : 102).items_center().justify_center().rounded(7)
          .font_medium().bg(enabled ? t.solid : t.selected).text_color(enabled ? t.solid_foreground : t.muted)
          .when(enabled, b => b.cursor_pointer().hover(s => s.opacity(0.88)).active(s => s.opacity(0.68))
            .on_click((_, cx) => this.forward(cx)))
          .child(this.pending ? icon("spinner", 14).spin(850) : active?.session ? "Update" : "Forward")))
      .when(!!this.error, el => el.child(div().text_size(12).text_color(t.blocked).child(this.error)));
  }

  render() {
    const t = theme(), { on, root } = this.origin;
    const sessions = activePreviews(on);
    const all = portRows(this.origin, this.detected, sessions);
    const previews = otherPreviews(all, sessions);
    const detected = all.filter(r => r.pid), processes = new Set(detected.flatMap(r => [...(r.pids || [r.pid])])).size;
    const forwarded = all.filter(r => r.session);
    const rows = this.filtered ? forwarded : all;
    const project = root?.split(/[\\/]/).pop() || root || "";
    const small = this.width < 730, inset = small ? 14 : 24;
    const widths = { remote: !!on, small, first: small ? 78 : 116, address: small ? 184 : 262, actions: on ? (small ? 156 : 176) : 0 };
    const empty = !rows.length && !previews.length;
    const list = v_flex().px(inset - 12).py(6).opacity(this.loaded || this.slow || !empty ? 1 : 0)
      .transition("opacity", { duration: 135, easing: "ease-out" })
      .children(rows.map(row => this.row(row, t, widths)))
      .when(!!previews.length, el => el.child(h_flex().h(32).px(12).gap(12).flex_none().items_center()
        .text_color(t.muted).font_medium().text_size(12)
        .child("Browser previews · " + (on || "Local")).child(div().flex_1().h(1).bg(t.border)))
        .children(previews.map(session => this.previewRow(session, t))))
      .when(empty && !!this.slow, el => el.child(h_flex().flex_1().justify_center().items_center().gap(8)
        .text_color(t.muted).child(icon("spinner").spin(850)).child("Finding ports…")))
      .when(empty && !!this.loaded, el => el.child(v_flex().flex_1().items_center().justify_center().gap(8)
        .child(icon("server", 24).text_color(t.muted))
        .child(div().font_medium().child(this.filtered ? "No forwarded ports" : this.warning ? "Discovery unavailable" : "No listening ports"))
        .child(div().max_w(460).text_center().text_size(13).text_color(t.muted)
          .child(this.warning || (this.filtered ? "Choose a service in All ports or enter a port below." :
            on ? "Start a service here or forward a port below." : "Start a service in this project.")))));
    const tab = (label, count, filtered) => h_flex().id("ports-" + filtered).w(filtered ? 108 : 88).gap(7).h(38).items_center()
      .cursor_pointer().text_color(!!this.filtered === filtered ? t.foreground : t.muted)
      .hover(s => s.text_color(t.foreground)).on_click((_, cx) => {
        this.filtered = filtered;
        this.scroll.reset();
        cx.notify();
      })
      .child(div().font_medium().child(label))
      .child(div().text_size(12).text_color(t.muted).child(this.loaded ? String(count) : " "));
    return v_flex().id("ports").size_full().rounded(8).bg(t.popover).text_color(t.foreground).text_size(13).overflow_hidden()
      .on_size_change(({ width }, cx) => {
        const next = width / (settings().zoom || 1);
        if (this.width !== undefined && Math.abs(next - this.width) < 0.5) return;
        this.width = next;
        cx.notify();
      })
      .child(h_flex().flex_none().px(inset).h(68).items_center().gap(10)
        .child(div().font_semibold().text_size(19).child("Ports"))
        .child(div().h(16).w(1).mx(4).bg(t.border))
        .child(div().truncate().text_color(t.muted).tooltip(root || "").child(project))
        .child(div().flex_1().min_w(0))
        .child(h_flex().flex_initial().min_w(0).max_w(220).gap(7).items_center().text_color(t.muted)
          .child(icon(on ? "server" : "monitor", 15))
          .child(div().truncate().tooltip(on || "Local").child(on ? "SSH · " + on : "Local")))
        .child(div().h(16).w(1).bg(t.border))
        .child(control("ports-refresh", this.refreshing ? "spinner" : "refresh", "Refresh ports", cx => this.refresh(cx, true), t))
        .child(control("ports-close", "x", "Close", () => closeOverlay(this.overlay), t)))
      .child(h_flex().mx(inset).h(40).relative().flex_none().gap(24).items_center().border_b(1).border_color(t.border)
        .child(tab("All ports", all.length, false))
        .when(!!on, el => el.child(tab("Forwarded", forwarded.length, true)))
        .child(div().flex_1())
        .when(!!this.loaded && !this.warning, el => el.child(div().text_size(12).text_color(t.muted)
          .tooltip(detected.length + " listening ports in this project").child(processes + (processes === 1 ? " process" : " processes"))))
        .child(div().id("tab-line").absolute().bottom(0).left(this.filtered ? 112 : 0).w(this.filtered ? 82 : 67).h(2)
          .rounded_full().bg(t.accent).transition("left", {duration: 150, easing: "ease-out"}).transition("width", 150)))
      .child(h_flex().px(inset).h(35).flex_none().items_center().text_color(t.muted).font_medium().text_size(12)
        .child(div().w(widths.first).flex_none().child(on ? "Remote" : "Port")).child(div().flex_1().child("Process"))
        .child(div().w(widths.address + widths.actions).flex_none().child("Local address")))
      .when(!!this.warning && !empty, el => el.child(div().px(inset).py(6).truncate().tooltip(this.warning)
        .text_size(12).text_color(t.blocked).child(this.warning)))
      .child(this.scroll.wrap("project-ports", list))
      .when(!!on, el => el.child(this.editor(t, all, small)));
  }
}
