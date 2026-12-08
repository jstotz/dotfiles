// The Tasks tab: the PRs I review (git/reviews.js) and the issues assigned to me
// (git/issues.js), mixed, newest first, in three folding sections: To Do (asking for
// me, no space yet), In Progress (any with a space: the row or Open goes there) and
// Reviewed (reviewed, no longer asking, no space). Start makes a space: for a PR, a
// worktree of it and Claude with review-prompt.md; for an issue, a new branch and
// Claude with issue-prompt.md (git/work-spaces.js); its chevron offers the same with
// my instructions added (task-start.js). A task whose repository no open
// space has checked out says so instead. The sidebar publishes the list; this draws it.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { shared, run, exec, spaces, openOverlay } from "herdr";
import { TASKS_KEY, toDo } from "../git/reviews.js";
import { requestSpaces } from "../git/work-spaces.js";
import { TEXT, SIZE, Icon, IconButton, GroupHeader } from "./ui.js";

const SECTIONS = [
  { id: "todo", label: "To Do", empty: "Nothing is waiting for a space." },
  { id: "progress", label: "In Progress", empty: "No task has a space." },
  { id: "reviewed", label: "Reviewed", empty: "No open PR you've reviewed without a space." },
];
// Which section a task shows in: a space moves it to In Progress.
const sectionOf = (r) => (r.space ? "progress" : r.section === "reviewed" ? "reviewed" : "todo");
const VERDICT = { APPROVED: "Approved", CHANGES_REQUESTED: "Changes requested", COMMENTED: "Commented" };
const newest = (a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "");

export const tasksState = () => shared(TASKS_KEY) ?? null;
/** The tab's indicator: tasks with no space yet, and whether a review request is among them. */
export function tasksWaiting() {
  const waiting = toDo(tasksState()?.list ?? []);
  return { count: waiting.length, urgent: waiting.some((r) => r.kind === "review") };
}

const openOnGitHub = (url) => {
  if (/^https:\/\/github\.com\//.test(url ?? "")) exec("open", [url]).catch(() => {});
};

export class Tasks {
  constructor(sidebar) {
    this.sidebar = sidebar; // the Spaces view, which polls GitHub
    try {
      this.folds = JSON.parse(localStorage.getItem("tasks.folds") ?? "{}") ?? {};
    } catch {
      this.folds = {};
    }
  }

  refreshButton(t) {
    const polls = [this.sidebar.reviews, this.sidebar.issues];
    if (polls.some((p) => p.busy))
      return h_flex()
        .size(SIZE.icon)
        .flex_none()
        .items_center()
        .justify_center()
        .child(Icon("spinner", 13).text_color(t.working).spin(900));
    const { review_requests, assigned_issues } = this.sidebar.settings;
    return IconButton({
      id: "tasks-refresh",
      icon: "refresh",
      label: "Check GitHub now",
      iconSize: 13,
      muted: true,
      onClick: (cx) => {
        if (review_requests) this.sidebar.reviews.refresh(cx, true);
        if (assigned_issues) this.sidebar.issues.refresh(cx, true);
      },
    });
  }

  toggle(id, cx) {
    this.folds[id] = !this.folds[id];
    localStorage.setItem("tasks.folds", JSON.stringify(this.folds));
    cx.notify();
  }

  action(r, t) {
    const pill = (id, label, primary, tip, onClick) =>
      div()
        .id(id)
        .flex_none()
        .px(8)
        .h(20)
        .flex()
        .items_center()
        .rounded(5)
        .text_size(TEXT.caption)
        .font_medium()
        .cursor_pointer()
        .when(primary, (el) => el.bg(t.accent).text_color(t.chrome).hover((s) => s.opacity(0.85)))
        .when(!primary, (el) =>
          el.border_1().border_color(t.border).text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)),
        )
        .when(Boolean(tip), (el) => el.tooltip(tip))
        .on_mouse_up("left", (_e, cx) => {
          cx.stop_propagation();
          onClick(cx);
        })
        .child(label);
    if (r.job && r.job.state !== "made" && !r.space)
      return h_flex()
        .flex_none()
        .gap(5)
        .items_center()
        .text_size(TEXT.caption)
        .text_color(t.muted)
        .child(Icon("spinner", 11).text_color(t.working).spin(900))
        .child(r.job.state === "queued" ? "Queued" : "Starting");
    if (r.space) return pill(`task-open-${r.id}`, "Open", false, null, () => run("space.select", { id: r.space }));
    if (r.job) return div().flex_none().text_size(TEXT.caption).text_color(t.muted).child("Opening…");
    if (!r.checkout) return null;
    const tip =
      r.kind === "issue"
        ? `New branch ${r.branch}, and Claude to plan it with you`
        : "A worktree of the PR, and Claude to map it for your review";
    return this.startButton(r, t, tip);
  }

  // Start, split: the label starts as is; the chevron opens the menu with Start with
  // instructions… (space-menu.js, task-start.js).
  startButton(r, t, tip) {
    const primary = r.kind === "review" && r.section === "requested";
    const half = (id) =>
      div()
        .id(id)
        .h_full()
        .flex()
        .items_center()
        .cursor_pointer()
        .when(primary, (el) => el.hover((s) => s.bg(t.chrome).opacity(0.85)))
        .when(!primary, (el) => el.hover((s) => s.bg(t.hover).text_color(t.foreground)));
    return h_flex()
      .flex_none()
      .h(20)
      .items_center()
      .rounded(5)
      .overflow_hidden()
      .text_size(TEXT.caption)
      .font_medium()
      .when(primary, (el) => el.bg(t.accent).text_color(t.chrome))
      .when(!primary, (el) => el.border_1().border_color(t.border).text_color(t.muted))
      .child(
        half(`task-start-${r.id}`)
          .px(8)
          .when(Boolean(tip), (el) => el.tooltip(tip))
          .on_mouse_up("left", (_e, cx) => {
            cx.stop_propagation();
            requestSpaces([r]);
          })
          .child("Start"),
      )
      .child(div().w(1).h_full().bg(primary ? t.chrome : t.border).opacity(primary ? 0.35 : 1))
      .child(
        half(`task-start-menu-${r.id}`)
          .px(3)
          .tooltip("More ways to start")
          .on_mouse_up("left", (_e, cx) => {
            cx.stop_propagation();
            openOverlay({ mod: "my-sidebar", kind: "popup", width: 230, height: 60, props: { view: "task-menu", item: r } });
          })
          .child(Icon("chevron-down", 11)),
      );
  }

  // The line under the title: repo#N (opens GitHub), then Draft if it is one, the PR's author and my verdict,
  // or the issue's labels and the open PRs that would close it.
  details(r, t) {
    const repo = r.repository.split("/").pop();
    const verdict = r.kind === "review" && (r.section === "reviewed" || r.space) ? VERDICT[r.review] : null;
    const extra =
      r.kind === "issue"
        ? [r.labels?.slice(0, 2).join(", "), r.prs?.length ? r.prs.map((n) => `PR #${n}`).join(", ") : ""]
        : [r.author];
    return h_flex()
      .min_w(0)
      .gap(5)
      .text_size(TEXT.caption)
      .text_color(t.dim)
      .child(
        div()
          .id(`task-link-${r.id}`)
          .flex_none()
          .cursor_pointer()
          .hover((s) => s.text_color(t.foreground).underline())
          .on_mouse_up("left", (_e, cx) => {
            cx.stop_propagation();
            openOnGitHub(r.url);
          })
          .child(`${repo}#${r.number}`),
      )
      .when(Boolean(r.draft), (el) => el.child(div().flex_none().text_color(t.muted).child("Draft")))
      .children(extra.filter(Boolean).map((text) => div().min_w(0).truncate().child(text)))
      .when(Boolean(verdict), (el) =>
        el.child(
          div()
            .flex_none()
            .text_color(r.review === "APPROVED" ? t.done : r.review === "CHANGES_REQUESTED" ? t.blocked : t.dim)
            .child(verdict),
        ),
      );
  }

  row(r, t, current) {
    const tip = r.space
      ? `Open its space: ${spaces().find((s) => s.id === r.space)?.name ?? ""}`
      : r.checkout || r.job
        ? r.title
        : `No open space has ${r.repository} checked out to make the worktree from.`;
    const fresh = r.section !== "reviewed" && !r.space && !r.job;
    const tone =
      r.kind === "issue"
        ? fresh ? t.done : t.dim
        : fresh ? t.accent : r.review === "APPROVED" ? t.done : t.dim;
    return h_flex()
      .id(`task-${r.id}`)
      .mx(4)
      .px(8)
      .py(5)
      .gap(8)
      .items_center()
      .rounded(6)
      .when(current, (el) => el.bg(t.selected))
      .when(!current, (el) => el.hover((s) => s.bg(t.hover)))
      .when(Boolean(r.space), (el) => el.cursor_pointer().on_click(() => run("space.select", { id: r.space })))
      .tooltip(tip)
      .child(Icon(r.kind === "issue" ? "issue" : "pull-request", 13).text_color(tone))
      .child(
        v_flex()
          .flex_1()
          .min_w(0)
          .gap(1)
          .child(
            div()
              .truncate()
              .text_color(fresh || r.space ? t.foreground : t.muted)
              .when(fresh && r.kind === "review", (el) => el.font_medium())
              .child(r.title),
          )
          .child(this.details(r, t)),
      )
      .child(this.action(r, t) ?? div());
  }

  render(t) {
    const state = tasksState();
    const list = state?.list ?? [];
    const current = spaces().find((s) => s.active)?.id;
    const body = v_flex().id("tasks-list").flex_1().min_h(0).overflow_y_scrollbar().pb(8);
    if (!state) return body.child(div().px(16).py(10).text_color(t.dim).child("Asking GitHub for your tasks…"));
    if (state.error)
      body.child(
        div().px(16).py(6).text_size(TEXT.caption).text_color(t.blocked).whitespace_normal().child(state.error),
      );
    const hasReviews = list.some((r) => r.kind === "review") || this.sidebar.settings.review_requests;
    SECTIONS.filter((s) => s.id !== "reviewed" || hasReviews).forEach((section, i) => {
      const rows = list.filter((r) => sectionOf(r) === section.id).sort(newest);
      const folded = Boolean(this.folds[section.id]);
      body.child(
        GroupHeader({
          id: `tasks-${section.id}`,
          label: section.label,
          count: rows.length,
          folded,
          divided: i > 0,
          onClick: (cx) => this.toggle(section.id, cx),
        }),
      );
      if (folded) return;
      if (!rows.length) body.child(div().px(30).pb(6).text_size(TEXT.caption).text_color(t.dim).child(section.empty));
      for (const r of rows) body.child(this.row(r, t, Boolean(r.space) && r.space === current));
    });
    return body;
  }
}
