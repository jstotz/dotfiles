// My Artifacts: the claude.ai artifacts the agents in the space on screen created
// or worked with, newest first; a click opens one. The list comes from the
// herdr-artifacts command (dotfiles), which reads the Claude Code transcripts of
// the space's folders: every terminal's folder in the space, and the space's own.
// Re-read when the space or its folders change, and every 30s while showing.
// Docs' titles change on claude.ai, so with docs in the list it also refreshes
// them in the background (`herdr-artifacts refresh-titles`, headless Claude
// Code), at most every 15 minutes for a space, and re-reads when that's done.
// This computer only: a remote space's transcripts are on its machine.
// With props {file} it is that Markdown file, rendered in a tab (document.js).
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { spaces, panes, exec, home, props, theme, settings } from "herdr";
import { Document } from "./document.js";

const TITLES_EVERY = 15 * 60 * 1000;
const isDoc = (a) => a.description === "Claude Doc" || a.url.includes("/code/artifact/");

const ago = (iso) => {
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (!isFinite(s)) return "";
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
};

export default class MyArtifacts extends View {
  init(_props, cx) {
    const file = props()?.file;
    if (file) { this.document = new Document(file, cx); return; }
    this.list = null; this.error = null; this.key = null; this.loading = false;
    this.titlesAt = new Map(); this.retitling = false;
    cx.timer.every(30000, (cx) => this.load(cx, true));
  }

  async close() { this.document?.close(); }

  // The space on screen and the folders its agents work in.
  place() {
    const space = spaces().find((s) => s.active);
    if (!space) return { space: null, folders: [] };
    const tabs = new Set((space.tabs ?? []).map((t) => t.id));
    const folders = new Set(panes().filter((p) => tabs.has(p.tab) && p.terminal && p.cwd).map((p) => p.cwd));
    if (space.folder) folders.add(space.folder);
    return { space, folders: [...folders].sort() };
  }

  load(cx, force) {
    const { space, folders } = this.place();
    const key = `${space?.id ?? ""}\n${folders.join("\n")}`;
    if ((!force && key === this.key) || this.loading) return;
    this.key = key;
    if (!folders.length || space?.machine) { this.list = []; this.remote = Boolean(space?.machine); return; }
    this.remote = false; this.loading = true;
    cx.spawn(async (cx) => {
      try {
        const r = await exec(`${home()}/.local/bin/herdr-artifacts`, ["--json", ...folders], { timeout: 60000 });
        if (key !== this.key) return;
        if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim() || `exit ${r.code}`);
        this.list = JSON.parse(r.stdout); this.error = null;
        this.retitle(cx, key, folders);
      } catch (e) { if (key === this.key) this.error = String(e.message ?? e); }
      finally { this.loading = false; cx.notify(); }
    });
  }

  // Docs' current titles from claude.ai, in the background, then the list again.
  retitle(cx, key, folders) {
    if (this.retitling || !(this.list ?? []).some(isDoc) || Date.now() - (this.titlesAt.get(key) ?? 0) < TITLES_EVERY) return;
    this.titlesAt.set(key, Date.now()); this.retitling = true;
    cx.spawn(async (cx) => {
      try { await exec(`${home()}/.local/bin/herdr-artifacts`, ["refresh-titles", ...folders], { timeout: 300000 }); }
      catch (e) { console.warn(`my-artifacts titles: ${e.message ?? e}`); }
      finally { this.retitling = false; if (key === this.key) this.load(cx, true); cx.notify(); }
    });
  }

  row(a, t) {
    const id = a.url.split("/").pop();
    const title = a.title ?? (a.description && a.description !== "Claude Doc" ? a.description : null) ?? `${a.description ?? "Artifact"} ${id.slice(0, 8)}`;
    const sub = [a.title && a.description ? a.description : null, a.created ? "created" : "used", ago(a.last), a.sessions.length > 1 ? `${a.sessions.length} sessions` : null].filter(Boolean).join(" · ");
    return h_flex().id(`artifact-${id}`).flex_none().px(8).py(6).gap(10).items_start().rounded(7).cursor_pointer()
      .hover((s) => s.bg(t.hover)).tooltip(a.url)
      .on_click((_e, cx) => cx.open_url(a.url))
      .child(svg("mods/my-artifacts/artifact.svg").size(14).flex_none().mt(2).text_color(a.created ? t.accent : t.dim))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(div().truncate().text_color(t.foreground).child(title))
        .child(div().truncate().text_size(11).text_color(t.dim).child(sub)));
  }

  render(cx) {
    if (this.document) return this.document.render();
    this.load(cx, false);
    const t = theme(), list = this.list ?? [], { space } = this.place();
    const empty = this.remote ? "Artifacts are read on this computer; this space is on another machine."
      : this.error ? `Couldn't read artifacts: ${this.error}`
      : this.list === null ? "Reading this space's sessions…" : "No artifacts from this space's agents yet.";
    return v_flex().id("my-artifacts").size_full().min_h(0).rounded(10).overflow_hidden().bg(t.background).border_1().border_color(t.border)
      .text_size(13).text_color(t.foreground)
      .child(h_flex().h(42).flex_none().px(14).gap(8).items_center().border_b(1).border_color(t.border)
        .child(div().font_semibold().child("Artifacts"))
        .child(div().h(24).px(8).flex().items_center().rounded(6).border_1().border_color(t.border).text_size(12).text_color(t.muted).child(String(list.length)))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.dim).child(space?.name ?? ""))
        .child(div().id("artifacts-refresh").px(6).py(2).rounded(5).text_size(12).text_color(this.loading || this.retitling ? t.working : t.dim).cursor_pointer()
          .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(this.retitling ? "Reading titles from claude.ai…" : "Read again")
          .on_click((_e, cx) => { this.load(cx, true); cx.notify(); }).child(this.loading ? "…" : "↻")))
      .child(v_flex().id("artifacts-list").flex_1().min_h(0).overflow_y_scrollbar().p(6)
        .children(list.map((a) => this.row(a, t)))
        .when(!list.length, (e) => e.child(div().p(8).text_color(t.dim).whitespace_normal().child(empty))));
  }
}
