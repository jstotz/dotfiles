// My Issues: the GitHub issues the space on screen works on, beside Branch PR's PRs in
// the right panel. My Sidebar decides which (mods/my-sidebar/git/issues.js): those
// linked to the space's branch (branch.<b>.herdr-issue: the space menu's "Link
// issues…", my-sidebar-issues, or Tasks' Start) and those its PR closes. It publishes
// them per space under SPACE_ISSUES. This never asks GitHub itself: it writes the refs it
// wants under WANT (gh.want.issues), again every minute while open, and My Sidebar's
// GitHub coordinator (mods/my-sidebar/git/github.js) answers under ISSUES (gh.issues).
// One issue opens straight to its details; several list first, and a click opens one.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, TextView } from "gpui-base";
import { spaces, shared, setShared, theme, openOverlay } from "herdr";
import { ago } from "./github.js";

const SPACE_ISSUES = "my-sidebar.space-issues";
const WANT = "gh.want";
const ISSUES = "gh.issues";
const REFRESH_MS = 60000;
// How often to look for a space or link change that needs issues not asked for yet.
// Not from render: setShared there would redraw again.
const CHECK_MS = 500;
const TEXT = { badge: 10, caption: 11, small: 12, body: 13, title: 15 };

const Icon = (name, size = 14) => svg(`mods/my-issues/${name}.svg`).size(size).flex_none();
const Markdown = (id, text) =>
  TextView.markdown(id, text).text_size(TEXT.body).w_full().min_w(0).scrollable(false).selectable(true);

export default class MyIssues extends View {
  init(_props, cx) {
    this.asked = ""; // the refs last asked for, joined
    this.open = {}; // space id -> the ref opened from its list
    cx.timer.every(CHECK_MS, (cx) => this.load(cx, false));
    cx.timer.every(REFRESH_MS, (cx) => this.load(cx, true));
  }

  // The coordinator's answer: ref -> issue or { error }, and the last failure.
  get cache() {
    return shared(ISSUES) ?? {};
  }

  get issues() {
    return this.cache.data ?? {};
  }

  get error() {
    return this.cache.error ?? null;
  }

  // Asked and not answered yet.
  get loading() {
    return (shared(WANT)?.issues?.at ?? 0) > (this.cache.served ?? 0);
  }

  place() {
    const space = spaces().find((s) => s.active) ?? null;
    const refs = (space && shared(SPACE_ISSUES)?.[space.id]) || [];
    return { space, refs };
  }

  // Asks the coordinator for the space's issues when they changed, or when forced (the
  // minute's refresh, the button). The same refs again wait for that: after a failed
  // answer, asking at once would ask GitHub every tick.
  load(_cx, force) {
    const { refs } = this.place();
    const key = refs.join("\n");
    if (!refs.length || (!force && key === this.asked)) return;
    this.asked = key;
    setShared(WANT, { ...(shared(WANT) ?? {}), issues: { refs, at: Date.now() } });
  }

  linkIssues(space) {
    openOverlay({ mod: "my-sidebar", kind: "dialog", width: 460, height: 480, props: { view: "issue-link", space: space.id } });
  }

  button(id, label, t, onClick, tip) {
    return div()
      .id(id)
      .flex_none()
      .px(6)
      .py(2)
      .rounded(5)
      .text_size(TEXT.small)
      .text_color(t.dim)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .when(Boolean(tip), (el) => el.tooltip(tip))
      .on_click((_e, cx) => onClick(cx))
      .child(label);
  }

  stateIcon(issue, t, size = 14) {
    const closed = issue.state === "CLOSED";
    const color = !closed ? t.ansi2 : issue.stateReason === "NOT_PLANNED" ? t.dim : t.ansi5;
    return Icon(closed ? "issue-closed" : "issue", size).text_color(color);
  }

  label(l, t) {
    return h_flex()
      .flex_none()
      .gap(5)
      .px(7)
      .h(20)
      .items_center()
      .rounded(10)
      .border_1()
      .border_color(t.border)
      .text_size(TEXT.caption)
      .text_color(t.muted)
      .child(div().size(8).rounded(4).bg(`#${l.color || "888888"}`))
      .child(l.name);
  }

  // A row in the list of several.
  row(issue, ref, space, t) {
    if (issue.error)
      return div().px(8).py(6).text_size(TEXT.small).text_color(t.ansi1).whitespace_normal().child(`${ref}: ${issue.error}`);
    const sub = [`${issue.repository.split("/").pop()}#${issue.number}`, issue.author, `updated ${ago(issue.updatedAt)}`];
    return h_flex()
      .id(`issue-row-${ref}`)
      .flex_none()
      .px(8)
      .py(7)
      .gap(10)
      .items_start()
      .rounded(7)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => {
        this.open[space.id] = ref;
        cx.notify();
      })
      .child(div().mt(2).child(this.stateIcon(issue, t)))
      .child(
        v_flex()
          .flex_1()
          .min_w(0)
          .gap(3)
          .child(div().whitespace_normal().text_color(t.foreground).child(issue.title))
          .child(div().truncate().text_size(TEXT.caption).text_color(t.dim).child(sub.join(" · ")))
          .when(issue.labels.length > 0, (el) =>
            el.child(h_flex().flex_wrap().gap(4).children(issue.labels.map((l) => this.label(l, t)))),
          ),
      );
  }

  section(title, t) {
    return div().pt(14).pb(6).text_size(TEXT.caption).font_semibold().text_color(t.dim).child(title.toUpperCase());
  }

  detail(issue, t) {
    const closed = issue.state === "CLOSED";
    const state = closed ? (issue.stateReason === "NOT_PLANNED" ? "Not planned" : "Closed") : "Open";
    const facts = [
      issue.assignees.length ? `Assigned to ${issue.assignees.join(", ")}` : "Unassigned",
      issue.milestone ? `Milestone ${issue.milestone}` : null,
    ].filter(Boolean);
    return v_flex()
      .px(14)
      .py(12)
      .gap(8)
      .child(div().text_size(TEXT.title).font_semibold().whitespace_normal().text_color(t.foreground).child(issue.title))
      .child(
        h_flex()
          .flex_wrap()
          .gap(6)
          .items_center()
          .text_size(TEXT.small)
          .text_color(t.dim)
          .child(
            h_flex()
              .gap(5)
              .px(8)
              .h(22)
              .items_center()
              .rounded(11)
              .bg(closed ? t.selected : t.ansi2)
              .text_color(closed ? t.foreground : t.background)
              .font_medium()
              .child(this.stateIcon(issue, closed ? t : { ...t, ansi2: t.background }, 12))
              .child(state),
          )
          .child(
            div()
              .id(`issue-link-${issue.ref}`)
              .cursor_pointer()
              .hover((s) => s.text_color(t.foreground).underline())
              .tooltip("Open on GitHub")
              .on_click((_e, cx) => cx.open_url(issue.url))
              .child(`${issue.repository}#${issue.number}`),
          )
          .child(`${issue.author} opened ${ago(issue.createdAt)}`),
      )
      .child(div().text_size(TEXT.small).text_color(t.dim).child(facts.join(" · ")))
      .when(issue.labels.length > 0, (el) =>
        el.child(h_flex().flex_wrap().gap(4).children(issue.labels.map((l) => this.label(l, t)))),
      )
      .when(issue.prs.length > 0, (el) =>
        el.child(this.section("Pull requests", t)).children(
          issue.prs.map((pr) =>
            h_flex()
              .id(`issue-pr-${issue.ref}-${pr.number}`)
              .gap(8)
              .py(3)
              .items_center()
              .cursor_pointer()
              .hover((s) => s.text_color(t.foreground))
              .text_color(t.muted)
              .on_click((_e, cx) => cx.open_url(pr.url))
              .child(
                Icon("pull-request", 13).text_color(
                  pr.state === "MERGED" ? t.ansi5 : pr.state === "CLOSED" ? t.ansi1 : pr.isDraft ? t.dim : t.ansi2,
                ),
              )
              .child(div().flex_1().min_w(0).truncate().child(`#${pr.number} ${pr.title}`)),
          ),
        ),
      )
      .child(this.section("Description", t))
      .child(Markdown(`issue-body-${issue.ref}`, issue.body || "_No description provided._"))
      .child(
        this.section(
          issue.commentCount > issue.comments.length
            ? `Comments (latest ${issue.comments.length} of ${issue.commentCount})`
            : `Comments (${issue.commentCount})`,
          t,
        ),
      )
      .when(!issue.comments.length, (el) => el.child(div().text_color(t.dim).child("No comments.")))
      .children(
        issue.comments.map((c) =>
          v_flex()
            .mb(8)
            .rounded(8)
            .border_1()
            .border_color(t.border)
            .child(
              h_flex()
                .px(10)
                .py(6)
                .gap(6)
                .border_b(1)
                .border_color(t.border)
                .text_size(TEXT.small)
                .child(div().font_semibold().text_color(t.foreground).child(c.author))
                .child(div().text_color(t.dim).child(ago(c.createdAt))),
            )
            .child(div().px(10).py(8).child(Markdown(`issue-comment-${c.id}`, c.body || "_No comment text._"))),
        ),
      );
  }

  render() {
    const t = theme();
    const { space, refs } = this.place();
    const opened = space && refs.includes(this.open[space.id]) ? this.open[space.id] : refs.length === 1 ? refs[0] : null;
    const issue = opened && this.issues[opened];
    const header = h_flex()
      .h(42)
      .flex_none()
      .px(14)
      .gap(8)
      .items_center()
      .border_b(1)
      .border_color(t.border)
      .when(Boolean(opened) && refs.length > 1, (el) =>
        el.child(
          div()
            .id("issues-back")
            .flex_none()
            .p(2)
            .rounded(4)
            .text_color(t.dim)
            .cursor_pointer()
            .hover((s) => s.bg(t.hover).text_color(t.foreground))
            .tooltip("All issues")
            .on_click((_e, cx) => {
              delete this.open[space.id];
              cx.notify();
            })
            .child(Icon("chevron-left", 14)),
        ),
      )
      .child(div().font_semibold().child("Issues"))
      .child(
        div()
          .h(24)
          .px(8)
          .flex()
          .items_center()
          .rounded(6)
          .border_1()
          .border_color(t.border)
          .text_size(TEXT.small)
          .text_color(t.muted)
          .child(String(refs.length)),
      )
      .child(div().flex_1().min_w(0).truncate().text_size(TEXT.small).text_color(t.dim).child(space?.name ?? ""))
      .when(Boolean(space), (el) =>
        el.child(this.button("issues-link", "Link…", t, () => this.linkIssues(space), "Link issues to this space's branch")),
      )
      .child(
        this.button("issues-refresh", this.loading ? "…" : "↻", t, (cx) => {
          this.load(cx, true);
          cx.notify();
        }, "Read again"),
      );

    const body = v_flex().id("issues-body").flex_1().min_h(0).overflow_y_scrollbar();
    const note = (text, color = t.dim) => div().p(14).text_color(color).whitespace_normal().child(text);
    if (this.error) body.child(note(`Couldn't read issues: ${this.error}`, t.ansi1));
    if (!space) body.child(note("No space is open."));
    else if (!refs.length)
      body.child(
        v_flex()
          .p(14)
          .gap(10)
          .child(
            div()
              .text_color(t.dim)
              .whitespace_normal()
              .child("No issues for this space. Link some to its branch, or open a PR that closes them."),
          )
          .child(
            div()
              .id("issues-link-empty")
              .flex_none()
              .self_start()
              .px(10)
              .h(26)
              .flex()
              .items_center()
              .rounded(6)
              .border_1()
              .border_color(t.border)
              .text_size(TEXT.small)
              .text_color(t.foreground)
              .cursor_pointer()
              .hover((s) => s.bg(t.hover))
              .on_click(() => this.linkIssues(space))
              .child("Link issues…"),
          ),
      );
    else if (opened && !issue) body.child(note("Reading the issue from GitHub…"));
    else if (issue?.error) body.child(note(`${opened}: ${issue.error}`, t.ansi1));
    else if (issue) body.child(this.detail(issue, t));
    else
      body.child(
        v_flex()
          .p(6)
          .children(refs.map((ref) => (this.issues[ref] ? this.row(this.issues[ref], ref, space, t) : note(`${ref}…`)))),
      );

    return v_flex()
      .id("my-issues")
      .size_full()
      .min_h(0)
      .rounded(10)
      .overflow_hidden()
      .bg(t.background)
      .border_1()
      .border_color(t.border)
      .text_size(TEXT.body)
      .text_color(t.foreground)
      .child(header)
      .child(body);
  }
}
