// Links issues to a space's branch (the space menu's "Link issues…"): the issues linked
// now, checked, then the open issues assigned to me. Click or Enter toggles one; type
// 123, owner/repo#123 or an issue URL and press Enter to link any other. Issues its PR
// closes show too, but only the PR can unlink them. Esc closes. git/issue-links.js
// writes the links.
import { div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { props, closeOverlay, theme, spaces, panes, shared, exec } from "herdr";
import { spaceFolder } from "../git/checkouts.js";
import { parseIssueRef, SPACE_ISSUES_KEY } from "../git/issues.js";
import { TASKS_KEY } from "../git/reviews.js";
import { linkedIssues, linkIssue, checkoutRepository } from "../git/issue-links.js";
import { TEXT, Icon } from "./ui.js";

const lower = (s) => String(s).toLowerCase();

export class IssueLink {
  init(_props, cx) {
    const p = props() ?? {};
    this.space = spaces().find((s) => s.id === p.space);
    this.folder = this.space && spaceFolder(this.space, panes());
    this.on = this.space?.machine ?? undefined;
    this.at = 0;
    this.text = "";
    this.error = "";
    this.linked = null; // null until read
    this.titles = {}; // "owner/repo#N" (lowercase) -> title, for issues not assigned to me
    this.input = InputState.new({ placeholder: "Filter, or 123, owner/repo#123 or an issue URL" });
    this.input.on("change", (_e, cx) => {
      this.text = this.input.value();
      this.at = 0;
      cx.notify();
    });
    this.input.on("submit", (_e, cx) => this.submit(cx));
    this.input.focus();
    cx.timer.after(300, () => this.input.focus());
    this.handle = cx.focus_handle();
    if (!this.folder) {
      this.error = "This space has no folder.";
      return;
    }
    cx.spawn(async (cx) => {
      try {
        this.repository = await checkoutRepository(this.folder, this.on);
        await this.reload();
        await this.lookUp(this.rows().filter((r) => !r.title).map((r) => r.ref));
      } catch (e) {
        this.error = String(e.message ?? e);
      }
      cx.notify();
    });
  }

  async reload() {
    const { branch, issues } = await linkedIssues(this.folder, this.on);
    this.branch = branch;
    this.linked = issues;
  }

  // Titles of linked issues that aren't in my assigned list, from GitHub.
  async lookUp(refs) {
    for (const ref of refs) {
      const [, repo, n] = /^(.+)#(\d+)$/.exec(ref) ?? [];
      if (!repo) continue;
      const r = await exec("gh", ["api", `repos/${repo}/issues/${n}`, "--jq", ".title"]);
      if (r.code === 0) this.titles[lower(ref)] = r.stdout.trim();
    }
  }

  assigned() {
    return (shared(TASKS_KEY)?.list ?? []).filter((r) => r.kind === "issue");
  }

  // [{ ref, title, linked, via }]: linked, then closed by the PR, then assigned to me.
  rows() {
    const linked = this.linked ?? [];
    const mine = new Set(linked.map(lower));
    const viaPR = (shared(SPACE_ISSUES_KEY)?.[this.space?.id] ?? []).filter((ref) => !mine.has(lower(ref)));
    const shown = new Set([...mine, ...viaPR.map(lower)]);
    const titleOf = (ref) =>
      this.assigned().find((r) => r.id === lower(ref))?.title ?? this.titles[lower(ref)] ?? "";
    const all = [
      ...linked.map((ref) => ({ ref, title: titleOf(ref), linked: true })),
      ...viaPR.map((ref) => ({ ref, title: titleOf(ref), linked: true, via: true })),
      ...this.assigned()
        .filter((r) => !shown.has(r.id))
        // This checkout's repository first.
        .sort((a, b) => (lower(b.repository) === lower(this.repository)) - (lower(a.repository) === lower(this.repository)))
        .map((r) => ({ ref: `${r.repository}#${r.number}`, title: r.title, linked: false })),
    ];
    const f = this.text.trim().toLowerCase();
    if (!f || parseIssueRef(f, this.repository)) return all;
    return all.filter((r) => r.title.toLowerCase().includes(f) || r.ref.toLowerCase().includes(f));
  }

  async toggle(row, cx) {
    if (!row || row.via) return;
    try {
      await linkIssue(this.folder, this.on, row.ref, !row.linked);
      await this.reload();
      this.error = "";
    } catch (e) {
      this.error = String(e.message ?? e);
    }
    cx.notify();
  }

  submit(cx) {
    const ref = parseIssueRef(this.text, this.repository);
    const rows = this.rows();
    if (!ref) return cx.spawn((cx) => this.toggle(rows[this.at], cx));
    const known = rows.find((r) => lower(r.ref) === lower(ref));
    if (known) return cx.spawn((cx) => this.toggle(known, cx));
    cx.spawn(async (cx) => {
      const [, repo, n] = /^(.+)#(\d+)$/.exec(ref);
      const r = await exec("gh", ["api", `repos/${repo}/issues/${n}`, "--jq", "[.title, (.pull_request != null)] | @tsv"]);
      const [title, isPR] = r.stdout.trim().split("\t");
      if (r.code !== 0) this.error = `No issue ${ref} on GitHub.`;
      else if (isPR === "true") this.error = `${ref} is a pull request, not an issue.`;
      else {
        this.titles[lower(ref)] = title;
        this.input.set_value("");
        this.text = "";
        return this.toggle({ ref, title, linked: false }, cx);
      }
      cx.notify();
    });
  }

  render() {
    const t = theme();
    const p = props() ?? {};
    const rows = this.linked ? this.rows() : [];
    const typed = parseIssueRef(this.text, this.repository);
    return v_flex()
      .id("issue-link")
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        const n = rows.length;
        if (e.key === "escape") closeOverlay(p.overlay);
        else if ((e.key === "down" || e.key === "up") && n)
          this.at = (this.at + (e.key === "down" ? 1 : n - 1)) % n;
        else return;
        cx.stop_propagation();
        cx.notify();
      })
      .size_full()
      .p(16)
      .gap(10)
      .bg(t.popover)
      .text_size(TEXT.body)
      .child(
        v_flex()
          .gap(2)
          .child(div().font_semibold().text_color(t.foreground).truncate().child(`Issues for ${this.space?.name ?? "space"}`))
          .when(Boolean(this.branch), (el) =>
            el.child(div().text_size(TEXT.caption).text_color(t.dim).truncate().child(`Linked to branch ${this.branch}`)),
          ),
      )
      .child(
        Input.new(this.input)
          .h(32)
          .px(10)
          .items_center()
          .rounded(6)
          .border(1)
          .border_color(t.accent)
          .bg(t.background)
          .text_color(t.foreground),
      )
      .when(Boolean(this.error), (el) => el.child(div().text_color(t.blocked).whitespace_normal().child(this.error)))
      .when(Boolean(typed) && !rows.some((r) => lower(r.ref) === lower(typed)), (el) =>
        el.child(div().text_size(TEXT.caption).text_color(t.dim).child(`Enter links ${typed}`)),
      )
      .child(
        v_flex()
          .id("issue-link-list")
          .flex_1()
          .min_h(0)
          .overflow_y_scrollbar()
          .children(
            rows.map((r, i) =>
              h_flex()
                .id(`issue-link-${i}`)
                .flex_none()
                .min_h(30)
                .px(10)
                .py(4)
                .gap(9)
                .rounded(7)
                .items_center()
                .when(!r.via, (el) => el.cursor_pointer())
                .text_color(r.via ? t.muted : t.foreground)
                .when(i === this.at, (el) => el.bg(t.selected))
                .when(i !== this.at, (el) => el.hover((st) => st.bg(t.hover)))
                .when(Boolean(r.via), (el) => el.tooltip("Its PR closes this issue"))
                .on_click((_e, cx) => cx.spawn((cx) => this.toggle(r, cx)))
                .child(
                  div()
                    .flex_none()
                    .size(14)
                    .flex()
                    .items_center()
                    .justify_center()
                    .rounded(3)
                    .border_1()
                    .border_color(r.linked ? t.accent : t.border)
                    .when(r.linked, (el) => el.bg(t.accent).text_color(t.chrome).child(Icon("check", 10))),
                )
                .child(
                  v_flex()
                    .flex_1()
                    .min_w(0)
                    .child(div().truncate().child(r.title || r.ref))
                    .child(
                      div()
                        .text_size(TEXT.caption)
                        .text_color(t.dim)
                        .truncate()
                        .child(r.via ? `${r.ref} · closed by its PR` : r.ref),
                    ),
                ),
            ),
          )
          .when(Boolean(this.linked) && !rows.length, (el) =>
            el.child(div().p(10).text_color(t.dim).child("No matching issues.")),
          )
          .when(!this.linked && !this.error, (el) => el.child(div().p(10).text_color(t.dim).child("Reading links…"))),
      );
  }
}
