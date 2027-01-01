// Adapted from Herdr App 0.1.21 files with Git status and branch controls.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { spaces, panes, focused, exec, watchFolder, theme, settings, window, props, checking, nextCommand, closeOverlay, layout } from "herdr";
import { FileView } from "./viewer.js";
import { PreviewConfirmation } from "./address.js";
import { Ports, openPorts } from "./ports.js";
import { stopAllPreviews } from "./web.js";
import { FloatingScroll } from "./scroll.js";
import { BranchPicker, gitBar, repository, lastSwitch, openBranches } from "./branches.js";

// The panels share data in one VM, but their host tasks belong to separate copies.
const scans = globalThis[Symbol.for("herdr-git-workspace-files.repoStatus.v2")] ??= new Map();

async function repoStatus(root, on, { after, visiting, urgent, allowInactive }, cx, current) {
  const repo = JSON.stringify([on, root]), now = Date.now();
  for (const [key, scan] of scans) {
    if (scan.pollAt <= now || (!scan.pollAt && scan.task.is_done())) scans.delete(key);
  }
  while (current()) {
    let scan = scans.get(repo);
    const pending = scan && !scan.pollAt && !scan.task.is_done();
    const reusable = scan?.status?.code === 0 && Date.now() < scan.pollAt
      && (scan.started >= after || (!urgent && Date.now() < scan.watchAt));
    if (!reusable && (!pending || (visiting && scan.started !== undefined && scan.started < after))) {
      if (!allowInactive && window()?.active === false) return null;
      const next = {};
      next.task = cx.spawn(async cx => {
        await cx.sleep(25); // Let both listeners for a watch batch join before starting Git.
        if (!allowInactive && window()?.active === false) return;
        next.started = Date.now();
        try {
          next.status = await exec("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"], { cwd: root, on });
        } catch (error) {
          next.error = error;
        } finally {
          const finished = Date.now(), duration = finished - next.started;
          const delay = duration < 500 ? 0 : Math.min(60000, 5 * duration);
          next.watchAt = finished + delay;
          next.pollAt = finished + Math.max(10000, delay);
          if (next.status?.code !== 0 && scans.get(repo) === next) scans.delete(repo);
        }
      });
      scans.set(repo, next);
      scan = next;
    }
    // Resume through our own host task, so another copy's close cannot cancel our follow-up work.
    while (current() && !scan.pollAt && !scan.task.is_done()) await cx.sleep(50);
    if (!current()) return null;
    if (!scan.pollAt) continue; // The scanning copy closed or reloaded.
    return scan;
  }
  return null;
}

function location() {
  const space = spaces().find(s => s.active), f = focused();
  const pane = f?.pane ? panes().find(p => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder, on, space: space?.id };
}
const key = () => JSON.stringify(location());
function findPanel(node) {
  if (!node) return null;
  if (node.id === "panel") return node;
  for (const child of node.children ?? []) {
    const hit = findPanel(child);
    if (hit) return hit;
  }
  return null;
}
const MAX_SAVED = 8;
function cloneEntries(entries) {
  const copy = new Map();
  if (!entries) return copy;
  for (const [k, list] of entries) copy.set(k, list.map(entry => ({ ...entry })));
  return copy;
}
const under = (root, path) => `${root.endsWith("/") ? root : root + "/"}${path}`;
const PER_FOLDER = 500, TOTAL = 5000;

function gitMark(xy) {
  if (xy.includes("U") || xy === "AA" || xy === "DD") return "U";
  if (xy.includes("D")) return "D";
  return xy === "??" || xy.includes("A") ? "A" : "M";
}

// Index parents from porcelain paths, even when those folders have never been opened.
function indexChanges(marks, root, output) {
  for (const record of output.split("\0")) {
    if (record.length < 4) continue;
    const mark = gitMark(record.slice(0, 2));
    let path = under(root, record.slice(3));
    marks[path] = mark;
    for (let slash = path.lastIndexOf("/"); slash > root.length; slash = path.lastIndexOf("/")) {
      path = path.slice(0, slash);
      const prior = marks[path];
      if (prior === mark || prior === "U") break;
      marks[path] = !prior || mark === "U" ? mark : "M";
    }
  }
}

// Use the same live theme roles as Changes. Keep colors out of the status cache.
function gitColor(t, mark) {
  if (mark === "A") return t.ansi2;
  if (mark === "D" || mark === "U") return t.ansi1;
  if (mark === "M") return t.blocked;
  return null;
}

// exec has no stdin, so keep each Windows command line well under its limit.
async function markIgnored(path, on, entries) {
  const batches = [];
  for (let i = 0; i < entries.length; i += 100) batches.push(entries.slice(i, i + 100));
  await Promise.all(batches.map(async batch => {
    try {
      const r = await exec("git", ["-c", "core.quotePath=false", "-C", path, "check-ignore", "--", ...batch.map(e => "./" + e.name)], { on });
      const ignored = new Set(r.stdout.split("\n"));
      for (const entry of batch) entry.ignored = ignored.has("./" + entry.name);
    } catch { /* Without Git the names simply stay undimmed. */ }
  }));
  return entries;
}

// Ask Git from the listed folder itself, so nested repositories apply their own rules.
async function directory(path, on) {
  const windowsDirectory = async () => {
    // Windows PowerShell otherwise uses the console code page; exec decodes UTF-8.
    // Links keep directory attributes even when dangling; check their target.
    // Other reparse points (OneDrive's folders) have no LinkType and are folders.
    // PowerShell reads curly single quotes as quotes too, so they're doubled like '.
    const r = await exec("powershell", ["-NoProfile", "-Command", "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); & { param($p) @(Get-ChildItem -LiteralPath $p -Force -ErrorAction Stop | Where-Object Name -ne '.git' | Select-Object -First 501 | ForEach-Object { @{ name=$_.Name; dir=($_.PSIsContainer -and (-not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) -or -not $_.LinkType -or ($_.Target -and [IO.Directory]::Exists(([IO.Path]::Combine([IO.Path]::GetDirectoryName($_.FullName), $_.Target[0])))))) } }) | ConvertTo-Json -Compress } '" + path.replace(/['‘’‚‛]/g, "$&$&") + "'"], { on });
    if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
    const result = JSON.parse(r.stdout || "[]");
    return markIgnored(path, on, Array.isArray(result) ? result : [result]);
  };
  if (!on && window()?.platform === "windows" && !settings()?.wsl) return windowsDirectory();
  // One command lists and checks, so dimmed names never flash and SSH needs no second round trip.
  // An empty kind separates the entries from the ignored names. Outside a repository Git prints none.
  // The ./ prefix keeps Git from reading names such as ":(top)x" as pathspec magic.
  const script = 'n=0; for p in "$1"/* "$1"/.[!.]* "$1"/..?*; do [ -e "$p" ] || [ -L "$p" ] || continue; name=${p##*/}; [ "$name" = .git ] && continue; if [ -d "$p" ]; then kind=d; else kind=f; fi; printf "%s\\0%s\\0" "$kind" "$name"; n=$((n+1)); [ "$n" -gt 500 ] && break; done; printf "\\0"; '
    + 'n=0; for p in "$1"/* "$1"/.[!.]* "$1"/..?*; do name=${p##*/}; [ "$name" = .git ] && continue; printf "./%s\\0" "$name"; n=$((n+1)); [ "$n" -gt 503 ] && break; done 2>/dev/null | git -C "$1" check-ignore -z --stdin 2>/dev/null; test -d "$1"';
  let r;
  try { r = await exec("sh", ["-c", script, "files", path], { on }); }
  catch (e) {
    if (on && String(e).includes("cannot start sh: program not found")) return windowsDirectory();
    throw e;
  }
  if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
  const fields = r.stdout.split("\0"), out = [];
  let i = 0;
  for (; fields[i]; i += 2) out.push({ name: fields[i + 1], dir: fields[i] === "d" });
  const ignored = new Set(fields.slice(i + 1));
  for (const entry of out) entry.ignored = ignored.has("./" + entry.name);
  return out;
}

export default class Files extends View {
  init(_props, cx) {
    if (props()?.ports) {
      this.picker = new Ports(props().ports, cx);
      return;
    }
    if (props()?.branchPicker) {
      this.picker = new BranchPicker(props().branchPicker, cx);
      return;
    }
    if (props()?.confirmPreview) {
      this.picker = new PreviewConfirmation(props().confirmPreview);
      return;
    }
    this.fileScroll = { apps: new FloatingScroll(cx), markdown: new FloatingScroll(cx) };
    if (props()?.preview) {
      const { path, on } = props().preview, overlay = props().overlay;
      this.detached = true;
      this.viewer = new FileView(path, on, () => closeOverlay(overlay), this.fileScroll, true);
      if (!checking()) this.viewer.load(cx);
      return;
    }
    this.ownsPreviews = props()?.bare === true;
    this.lastSwitch = lastSwitch();
    this.treeScroll = new FloatingScroll(cx);
    this.saved = new Map();
    this.drafts = new Map();
    this.entries = new Map(); this.folders = new Set(); this.pending = new Set(); this.marks = {};
    if (checking()) return;
    cx.spawn(async () => {
      for (;;) {
        const command = await nextCommand();
        if (command === "branches" && this.repo && this.current(this.context)) openBranches(this.repo);
      }
    });
    if (this.visible()) this.refresh(cx);
    cx.timer.every(500, cx => this.refreshIfDue(cx));
  }

  visible() {
    if (window()?.visible === false) return false;
    if (props()?.bare !== true) return true;
    try {
      const panel = typeof layout === "function" ? findPanel(layout()) : null;
      return !panel || (!panel.hidden && panel.children?.[0]?.active === "files");
    } catch {
      return true;
    }
  }

  refreshIfDue(cx) {
    const shown = this.visible();
    const active = window()?.active !== false, context = this.context;
    const refocused = active && this.windowActive === false;
    this.windowActive = active;
    if (!context) {
      if (shown && active && !this.loading) this.refresh(cx);
      return;
    }
    const change = lastSwitch();
    if (change && change !== this.lastSwitch) {
      this.lastSwitch = change;
      if (this.repo?.root === change.root && context.on === change.on) {
        this.show(null);
        context.catchUp = true;
        context.dirtyAt = Date.now() + 1;
      }
    }
    if (refocused && (context.dirtyAt || !context.watch)) context.catchUp = true;
    if (!shown) {
      this.wasHidden = true;
      return;
    }
    const revealed = this.wasHidden;
    this.wasHidden = false;
    if (revealed && context.dirtyAt) context.catchUp = true;
    if (!active || this.loading) return;
    const now = Date.now();
    if (context.catchUp || (context.dirtyAt && now >= context.watchAt) || now >= context.pollAt) this.refresh(cx);
  }

  watch(root, context, cx) {
    if (context.on || context.watch?.root === root) return;
    context.watch?.pending?.cancel();
    const watch = { root };
    context.watch = watch;
    cx.spawn(async cx => {
      try {
        while (this.context === context && context.watch === watch) {
          watch.pending = watchFolder(root);
          const paths = await watch.pending;
          if (paths.length && context.watch === watch && this.current(context)) {
            context.dirtyAt = Date.now() + 1;
            if (this.visible()) this.refreshIfDue(cx);
          }
        }
      } catch {
        if (context.watch === watch) context.watch = null;
      }
    });
  }

  current(context) {
    return this.context === context && key() === context.key;
  }

  saveSnapshot(contextKey) {
    const snapshot = {
      folders: new Set(this.folders),
      file: this.file,
      entries: cloneEntries(this.entries),
      marks: { ...this.marks },
      repo: this.repo ? { ...this.repo } : null,
      limited: Boolean(this.limited),
    };
    this.saved.delete(contextKey);
    this.saved.set(contextKey, snapshot);
    while (this.saved.size > MAX_SAVED) {
      this.saved.delete(this.saved.keys().next().value);
    }
  }

  readSnapshot(contextKey) {
    const saved = this.saved.get(contextKey);
    if (!saved) return null;
    this.saved.delete(contextKey);
    this.saved.set(contextKey, saved);
    return saved;
  }

  async loadFolder(path, context) {
    const { on, cwd: root } = context;
    const entries = await directory(path ? under(root, path) : root, on);
    if (!this.current(context) || (path && !this.folders.has(path))) return false;
    const used = [...this.entries.entries()].filter(([p]) => p !== path).reduce((n, [, e]) => n + e.length, 0);
    this.entries.set(path, entries.slice(0, Math.max(0, Math.min(PER_FOLDER, TOTAL - used))).sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name)));
    const hitLimit = entries.length > PER_FOLDER || used + entries.length > TOTAL;
    if (hitLimit) this.limited = true;
    return hitLimit;
  }

  refresh(cx) {
    const { cwd, on } = location(), next = key();
    const visiting = next !== this.context?.key;
    if (visiting) {
      if (this.context) {
        this.saveSnapshot(this.context.key);
        this.context.watch?.pending?.cancel();
      }
      const saved = this.readSnapshot(next);
      this.context = { key: next, cwd, on, dirtyAt: 0 };
      this.root = cwd;
      this.on = on;
      this.entries = saved ? cloneEntries(saved.entries) : new Map();
      this.folders = new Set(saved?.folders);
      this.pending = new Set();
      this.marks = saved?.marks ? { ...saved.marks } : {};
      this.repo = saved?.repo ? { ...saved.repo } : null;
      this.show(null);
      this.error = null;
      this.limited = Boolean(saved?.limited);
      this.loading = false;
      if (saved?.file) this.show(saved.file, cx, false, false);
    }
    const context = this.context;
    const now = Date.now();
    if (!cwd) {
      context.catchUp = false;
      context.dirtyAt = 0;
      context.pollAt = now + 10000;
      return;
    }
    if (this.loading) return;
    if (context.catchUp && !context.dirtyAt) context.dirtyAt = now + 1;
    const request = {
      after: visiting ? now + 1 : context.dirtyAt || (context.lastStatus ?? -1) + 1,
      visiting,
      urgent: visiting || context.catchUp,
      allowInactive: visiting,
    };
    context.catchUp = false;
    context.pollAt = context.watchAt = now + 10000;
    this.loading = true;
    if (!this.entries.has("")) this.limited = false;
    if (visiting && !this.entries.has("")) {
      cx.timer.after(150, cx => {
        if (!this.current(context) || !this.loading || this.entries.has("")) return;
        context.showLoading = true;
        cx.notify();
      });
    }
    cx.spawn(async cx => {
      try {
        this.watch(cwd, context, cx);
        const dirtyAtListing = context.dirtyAt;
        let limited = false;
        for (const path of ["", ...this.folders]) {
          if (!this.current(context)) return;
          // Switching branches can remove an expanded directory.
          if (path) {
            const slash = path.lastIndexOf("/");
            const parent = slash < 0 ? "" : path.slice(0, slash);
            if (!this.entries.get(parent)?.some(e => e.dir && e.name === path.slice(slash + 1))) {
              this.folders.delete(path);
              this.entries.delete(path);
              continue;
            }
          }
          if (await this.loadFolder(path, context)) limited = true;
        }
        if (!this.current(context)) return;
        this.limited = limited;
        const repo = await repository(cwd, on).catch(() => null);
        if (!this.current(context)) return;
        if (this.repo && this.repo.branch !== repo?.branch && this.file) this.show(null);
        this.repo = repo;
        const marks = {};
        let covered = dirtyAtListing;
        if (repo) {
          const { root } = repo;
          const scan = await repoStatus(root, on, request, cx, () => this.context === context);
          if (!scan || !this.current(context)) return;
          const { status, started, pollAt, watchAt } = scan;
          context.lastStatus = started;
          context.pollAt = pollAt;
          context.watchAt = watchAt;
          covered = Math.min(dirtyAtListing, started);
          if (request.urgent && request.after > started) context.catchUp = true;
          if (status?.code === 0) indexChanges(marks, root, status.stdout);
        } else {
          context.watchAt = Date.now();
        }
        if (!this.current(context)) return;
        if (context.dirtyAt <= covered) context.dirtyAt = 0;
        this.marks = marks; this.error = null;
      } catch (e) { if (this.current(context)) this.error = String(e); }
      finally {
        if (this.context === context) {
          this.loading = false;
          cx.notify();
        }
      }
    });
  }

  toggle(path, cx) {
    if (this.folders.has(path)) {
      for (const folder of [...this.folders]) if (folder === path || folder.startsWith(path + "/")) {
        this.folders.delete(folder);
        this.entries.delete(folder);
      }
    } else {
      this.folders.add(path);
      if (!this.entries.has(path) && !this.pending.has(path)) {
        const context = this.context;
        this.pending.add(path);
        cx.spawn(async cx => {
          try { await this.loadFolder(path, context); }
          catch (e) { if (this.current(context)) this.error = String(e); }
          finally { if (this.context === context) { this.pending.delete(path); cx.notify(); } }
        });
      }
    }
    cx.notify();
  }

  // A tab or branch change must not silently discard a draft or retarget its save.
  show(path, cx, closing = false, notify = true) {
    const previous = this.viewer;
    if (previous) {
      previous.menu = false;
      this.fileScroll.apps.reset();
      this.fileScroll.markdown.reset();
      if (!closing && (previous.dirty || previous.saving)) {
        previous.source?.blur();
        this.drafts.set(previous.path, previous);
      } else previous.dispose();
    }
    this.viewer = null;
    this.file = path;
    if (!path || !cx) return;
    const absolute = under(this.root, path);
    if (!this.on && this.drafts.has(absolute)) {
      this.viewer = this.drafts.get(absolute);
      this.drafts.delete(absolute);
      this.viewer.confirm = false;
    } else {
      const view = new FileView(absolute, this.on, cx => {
        if (this.viewer !== view) return;
        this.show(null, cx, true);
        cx.notify();
      }, this.fileScroll);
      this.viewer = view;
      view.load(cx);
    }
    if (notify) cx.notify();
  }

  async close() {
    this.context?.watch?.pending?.cancel();
    const pending = [this.viewer?.dispose(), this.picker?.close?.()];
    if (this.ownsPreviews) pending.push(stopAllPreviews());
    this.drafts?.forEach(view => pending.push(view.dispose()));
    await Promise.all(pending);
  }

  rows(prefix, depth, out, t) {
    if (out.length >= TOTAL || depth > 40) return out;
    for (const entry of this.entries.get(prefix) ?? []) {
      if (out.length >= TOTAL) break;
      const path = prefix ? `${prefix}/${entry.name}` : entry.name, open = this.folders.has(path), mark = this.marks[under(this.root, path)];
      const color = gitColor(t, mark);
      const draft = !this.on && !entry.dir && this.drafts.get(under(this.root, path))?.dirty;
      out.push(h_flex().id(`file-${path}`).h(28).flex_none().pl(8 + depth * 18).pr(8).gap(7).items_center().rounded(7).cursor_pointer().hover(s => s.bg(t.hover))
        .on_click((_e, cx) => entry.dir ? this.toggle(path, cx) : this.show(path, cx))
        .child(entry.dir ? svg(`mods/herdr-git-workspace-files/chevron-${open ? "down" : "right"}.svg`).size(12).flex_none().text_color(t.dim) : div().w(12).flex_none())
        .child(svg(`mods/herdr-git-workspace-files/${entry.dir ? "folder" : "file"}.svg`).size(14).flex_none().text_color(color ?? (entry.ignored ? t.dim : t.muted)))
        .child(div().flex_1().min_w(0).truncate().text_color(color ?? (entry.ignored ? t.dim : t.foreground)).child(entry.name))
        .when(!!draft, el => el.child(div().size(6).rounded_full().bg(t.accent).tooltip("Unsaved changes")))
        .when(Boolean(color), el => el.child(h_flex().w(14).flex_none().items_center().justify_center()
          .child(entry.dir ? div().size(6).rounded_full().bg(color) : div().text_size(11).font_medium().text_color(color).child(mark)))));
      if (entry.dir && open) this.rows(path, depth + 1, out, t);
    }
    return out;
  }

  render(cx) {
    if (this.picker) return this.picker.render();
    if (this.detached) return v_flex().size_full().text_size(13).text_color(theme().foreground)
      .bg(theme().background).child(this.viewer.render(theme()));
    if (!checking()) {
      if (this.visible()) {
        if (key() !== this.context?.key) this.refresh(cx);
        else this.refreshIfDue(cx);
      } else {
        this.wasHidden = true;
      }
    }
    const t = theme();
    const bare = props()?.bare === true;
    const waiting = this.loading && !this.entries.has("");
    const empty = waiting ? (this.context?.showLoading ? "Loading files…" : "") : this.root ? "No files" : "No folder";
    return v_flex().id("files").size_full().min_h(0).overflow_hidden().text_color(t.foreground).text_size(13)
      .when(!bare, el => el.rounded(10).bg(t.background).border_1().border_color(t.border))
      .when(!this.viewer, row => row.child(h_flex().h(bare ? 32 : 42).flex_none().px(14).gap(8).items_center()
        .when(bare, el => el.text_size(12.5))
        .when(!bare, el => el.border_b(1).border_color(t.border))
        .child((bare ? div().font_medium() : div().font_semibold()).child("Files"))
        .child(div().flex_1().min_w(0).truncate().text_right().text_size(bare ? 12.5 : 12).text_color(t.dim).child(this.root?.split(/[\\/]/).pop() ?? ""))
        .child(h_flex().id("files-ports").h(24).px(5).gap(5).flex_none().items_center().rounded(6).text_color(t.muted)
          .tooltip("Project ports").accessibility_label("Project ports").cursor_pointer()
          .hover(s => s.bg(t.hover).text_color(t.foreground))
          .on_click(() => openPorts(this.repo?.root || this.root, this.on))
          .child(svg("mods/workspace-chrome/server.svg").size(14)).child("Ports"))))
      .when(!this.file, el => el.child(this.treeScroll.wrap("files-tree", v_flex().p(6).children(this.rows("", 0, [], t))
        .when(Boolean(this.error) || (!this.entries.get("")?.length && !!empty), el => el.child(div().p(8).text_size(12).text_color(t.dim).child(this.error || empty)))
        .when(this.limited, el => el.child(div().p(8).text_size(11).text_color(t.dim).child("File list limited to 500 entries per folder and 5,000 total"))))))
      .when(!!this.viewer, el => el.child(this.viewer.render(t)))
      .when(Boolean(this.repo), el => el.child(gitBar(this.repo, t)));
  }
}
