import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Input, InputState } from "gpui-base";
import { FloatingScroll } from "./scroll.js";
import { exec, openOverlay, closeOverlay, theme, props, checking } from "herdr";

const icon = (name, size = 14) => svg(`mods/workspace-chrome/${name}.svg`).size(size).flex_none();
const changed = Symbol.for("herdr-git-workspace-files.last-switch");
export const lastSwitch = () => globalThis[changed];

export async function repository(cwd, on) {
  // Ask for the root and branch in the same round trip, including on SSH.
  const result = await exec("git", ["rev-parse", "--show-toplevel", "--symbolic-full-name", "HEAD"], { cwd, on });
  const [root, ref] = result.stdout.trimEnd().split(/\r?\n/);
  if (!root) return null;
  if (result.code === 0) return { root, on, branch: ref?.startsWith("refs/heads/") ? ref.slice(11) : null };
  // An unborn branch has a symbolic HEAD, but no commit to resolve yet.
  const head = await exec("git", ["symbolic-ref", "--quiet", "HEAD"], { cwd, on });
  return head.code === 0 ? { root, on, branch: head.stdout.trim().slice(11) } : null;
}

function worktrees({root, on}) {
  openOverlay({ mod: "worktree", kind: "dialog", width: 560, height: 480,
    props: { folder: root, machine: on, action: "open" } });
}

export function openBranches(repo) {
  openOverlay({ mod: "herdr-git-workspace-files", kind: "dialog", width: 580, height: 500, props: { branchPicker: repo } });
}

export function gitBar(repo, t) {
  const branch = repo.branch || "Detached HEAD";
  const button = (id, hint, click) => h_flex().id(id).h(24).px(7).gap(6).items_center()
    .rounded(6).cursor_pointer().hover(s => s.bg(t.hover).text_color(t.foreground))
    .tooltip(hint).accessibility_label(hint).on_click(click);
  return h_flex().h(32).flex_none().items_center().px(7).gap(5).border_t(1).border_color(t.border)
    .text_size(12).text_color(t.muted)
    .child(button("files-branch", "Switch branch · " + branch, () => openBranches(repo))
      .flex_initial().min_w(0).child(icon("git-branch"))
      .child(div().min_w(0).truncate().text_color(t.foreground).child(branch)).child(icon("chevron-down", 12)))
    .child(div().flex_1().min_w(0))
    .child(button("files-worktrees", "Open worktree · " + repo.root, () => worktrees(repo))
      .flex_none().child(icon("layers")).child("Worktrees").child(icon("chevron-down", 12)));
}

// Read the configured upstream, not an assumed origin/<local-name>.
export const branchFormat = "--format=%(HEAD)%09%(refname)%09%(symref)%09%(upstream)%09%(upstream:remotename)%09%(upstream:remoteref)%09%(worktreepath)";

export function branches(stdout) {
  const local = [], occupied = [], remote = [], represented = new Set();
  for (const line of stdout.split("\n")) {
    const [head, ref, sym, trackingRef, upstreamRemote, upstreamRef, path] = line.split("\t");
    if (!ref || sym) continue;
    if (ref.startsWith("refs/heads/")) {
      const name = ref.slice(11), current = head === "*", elsewhere = !current && !!path;
      const upstreamName = upstreamRef?.replace(/^refs\/heads\//, "");
      const upstream = upstreamRemote && upstreamRemote !== "." && upstreamName
        ? upstreamRemote + "/" + upstreamName : "";
      if (upstream) represented.add(trackingRef);
      const item = { ref, name, current, elsewhere, upstream, alias: upstream && upstreamName !== name ? upstream : "" };
      if (current) local.unshift(item);
      else (elsewhere ? occupied : local).push(item);
    } else if (ref.startsWith("refs/remotes/")) {
      const name = ref.slice(13);
      if (name.includes("/") && !name.endsWith("/HEAD")) remote.push({ ref, name, remote: true });
    }
  }
  const names = new Set([...local, ...occupied].map(b => b.name));
  return [...local, ...occupied, ...remote.filter(b =>
    !represented.has(b.ref) && !names.has(b.name.slice(b.name.indexOf("/") + 1)))];
}

export async function switchTo(repo, item) {
  const { root: cwd, on } = repo;
  const args = ["switch", "--no-overwrite-ignore", "--no-guess"];
  if (item.remote) args.push("--track");
  const r = await exec("git", [...args, "--", item.remote ? item.ref : item.name], { cwd, on });
  if (r.code !== 0) throw new Error(r.stderr.trim() || "Git could not switch branches.");
  globalThis[changed] = { root: cwd, on };
}

export class BranchPicker {
  constructor(repo, cx) {
    this.repo = repo;
    this.overlay = props()?.overlay;
    this.rows = [];
    this.at = 0;
    this.handle = cx.focus_handle();
    this.scroll = new FloatingScroll(cx);
    this.input = InputState.new({ placeholder: "Search branches or upstreams" });
    this.input.on("change", (_e, cx) => {
      this.at = 0;
      this.error = "";
      this.scroll.reset();
      cx.notify();
    });
    this.input.on("submit", (_e, cx) => this.choose(this.filtered()[this.at], cx));
    if (checking()) return;
    this.handle.focus();
    this.input.focus();
    this.loading = true;
    this.showLoading = false;
    this.delay = cx.timer?.after(150, cx => {
      if (!this.loading) return;
      this.showLoading = true;
      cx.notify();
    });
    cx.spawn(async cx => {
      try {
        const r = await exec("git", ["for-each-ref", "--sort=-committerdate", branchFormat, "refs/heads", "refs/remotes"],
          { cwd: repo.root, on: repo.on });
        if (r.code !== 0) throw new Error(r.stderr.trim() || "Could not read branches.");
        this.rows = branches(r.stdout);
      } catch (e) { this.error = String(e); }
      finally {
        this.loading = false;
        this.showLoading = false;
        this.delay?.cancel?.();
        cx.notify();
      }
    });
  }

  close() {
    this.delay?.cancel?.();
  }

  filtered() {
    const q = this.input.value().trim().toLowerCase();
    return q ? this.rows.filter(b => b.name.toLowerCase().includes(q) || b.upstream?.toLowerCase().includes(q)) : this.rows;
  }

  choose(item, cx) {
    if (!item || this.busy) return;
    if (item.current || item.elsewhere) {
      closeOverlay(this.overlay);
      if (item.elsewhere) worktrees(this.repo);
      return;
    }
    this.error = "";
    this.busy = item.name;
    cx.notify();
    cx.spawn(async cx => {
      try {
        await switchTo(this.repo, item);
        closeOverlay(this.overlay);
      } catch (e) {
        this.error = String(e);
        this.busy = null;
        cx.notify();
      }
    });
  }

  render() {
    const t = theme(), rows = this.filtered();
    const row = (b, i) => h_flex().id(b.ref).h(33).flex_none().gap(9).px(10).items_center().rounded(7)
      .tooltip(b.upstream ? b.name + " → " + b.upstream : b.name)
      .cursor_pointer().when(i === this.at, el => el.bg(t.selected))
      .when(i !== this.at, el => el.hover(s => s.bg(t.hover)))
      .on_click((_e, cx) => this.choose(b, cx))
      .child(icon(b.current ? "check" : b.elsewhere ? "layers" : b.remote ? "server" : "git-branch")
        .text_color(b.current ? t.accent : t.muted))
      .child(div().flex_1().min_w(0).truncate().when(b.current, el => el.font_medium()).child(b.name))
      .when(Boolean(b.alias), el => el.child(div().flex_initial().min_w(0).max_w(246).truncate()
        .text_size(12).text_color(t.muted).child("→  " + b.alias)))
      .when(b.current, el => el.child(div().flex_none().text_size(11.5).text_color(t.accent).child("Current")))
      .when(b.elsewhere, el => el.child(icon("chevron-right", 13).text_color(t.dim)))
      .when(b.remote, el => el.child(div().flex_none().text_size(11.5).text_color(t.muted).child("Track")));
    // Keyboard selection indexes branches only. Scrolling also counts visible headings.
    const children = [], positions = [];
    const group = b => b.remote ? "Remote" : b.elsewhere ? "In other worktrees" : "Local";
    for (let i = 0; i < rows.length;) {
      const label = group(rows[i]);
      let end = i + 1;
      while (end < rows.length && group(rows[end]) === label) end++;
      children.push(h_flex().flex_none().h(29).px(9).gap(8).items_center().text_size(11.5)
        .child(div().font_medium().text_color(t.muted).child(label))
        .child(div().text_color(t.dim).child(String(end - i)))
        .child(div().flex_1().h(1).bg(t.border)));
      for (; i < end; i++) {
        positions.push(children.length);
        children.push(row(rows[i], i));
      }
    }
    const folder = this.repo.root.split("/").pop();
    const emptyMessage = this.loading
      ? (this.showLoading ? "Loading branches…" : "")
      : this.error ? "" : this.rows.length ? "No matching branches" : "No branches yet";
    return v_flex().id("branch-picker").size_full().p(14).gap(10).bg(t.popover).text_color(t.foreground)
      .text_size(13).track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape") return closeOverlay(this.overlay);
        if (e.key === "enter") return this.choose(rows[this.at], cx);
        if (!rows.length || !["up","down"].includes(e.key)) return;
        this.at = (this.at + (e.key === "down" ? 1 : -1) + rows.length) % rows.length;
        this.scroll.handle.scroll_to_item(this.at === 0 ? 0 : positions[this.at]);
        this.scroll.track(cx);
        cx.stop_propagation();
        cx.notify();
      })
      .child(h_flex().items_center().gap(12)
        .child(div().flex_none().font_semibold().child("Switch branch"))
        .child(div().flex_1().min_w(0).truncate().text_right().text_size(12).text_color(t.muted)
          .child(this.repo.on ? this.repo.on + " · " + folder : folder)))
      .child(Input.new(this.input).h(32).px(10).items_center().rounded(6).border_1().border_color(t.accent)
        .bg(t.background).text_color(t.foreground))
      .child(this.scroll.wrap("branch-list", v_flex()
          .children(children)
          .when(!rows.length && Boolean(emptyMessage), el => el.child(div().p(10).text_color(t.muted).child(emptyMessage)))))
      .when(Boolean(this.error), el => el.child(div().id("git-error").max_h(96).overflow_y_scroll()
        .text_size(12).text_color(t.blocked).child(this.error)))
      .child(h_flex().text_size(11).text_color(t.muted).gap(8)
        .child(div().flex_1().min_w(0).truncate().child(this.busy ? "Switching to " + this.busy + "…" : rows.length === 1 ? "1 branch" : rows.length + " branches"))
        .child("↑↓ select   ↵ open   esc close"));
  }
}
