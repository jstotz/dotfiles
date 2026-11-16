// The Reviews tab: the PRs I review (git/reviews.js), in three folding sections:
// Requested (asking for me, no space yet), In Progress (any with a space: the row or
// Open goes there) and Reviewed (reviewed, no longer asking, no space). Start makes
// one: a worktree of the PR, a space in the "Reviews" group, and Claude with
// review-prompt.md (git/review-spaces.js). A PR whose repository no open space has
// checked out says so instead. The sidebar publishes the list; this only draws it.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { shared, theme, run, exec, spaces } from "herdr";
import { REVIEWS_KEY, waiting } from "../git/reviews.js";
import { requestReviewSpaces } from "../git/review-spaces.js";
import { TEXT, SIZE, Icon, IconButton, GroupHeader } from "./ui.js";

const SECTIONS = [
  { id: "requested", label: "Requested", empty: "No PR is waiting for a space." },
  { id: "progress", label: "In Progress", empty: "No review has a space." },
  { id: "reviewed", label: "Reviewed", empty: "No open PR you've reviewed without a space." },
];
// Which section a PR shows in: a space moves it to In Progress.
const sectionOf = (r) => (r.space ? "progress" : r.section);
const VERDICT = { APPROVED: "Approved", CHANGES_REQUESTED: "Changes requested", COMMENTED: "Commented" };

export const reviewsState = () => shared(REVIEWS_KEY) ?? null;
/** The tab's indicator: requested PRs that have no space yet. */
export const reviewsWaiting = () => waiting(reviewsState()?.list ?? []);

const openOnGitHub = (url) => {
  if (/^https:\/\/github\.com\//.test(url ?? "")) exec("open", [url]).catch(() => {});
};

export class Reviews {
  constructor(sidebar) {
    this.sidebar = sidebar; // the Spaces view, which polls GitHub
    try {
      this.folds = JSON.parse(localStorage.getItem("reviews.folds") ?? "{}") ?? {};
    } catch {
      this.folds = {};
    }
  }

  refreshButton(t) {
    const poller = this.sidebar.reviews;
    if (poller.busy)
      return h_flex()
        .size(SIZE.icon)
        .flex_none()
        .items_center()
        .justify_center()
        .child(Icon("spinner", 13).text_color(t.working).spin(900));
    return IconButton({
      id: "reviews-refresh",
      icon: "refresh",
      label: "Check GitHub now",
      iconSize: 13,
      muted: true,
      onClick: (cx) => poller.refresh(cx, true),
    });
  }

  toggle(id, cx) {
    this.folds[id] = !this.folds[id];
    localStorage.setItem("reviews.folds", JSON.stringify(this.folds));
    cx.notify();
  }

  action(r, t) {
    const pill = (id, label, primary, onClick) =>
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
    if (r.space) return pill(`review-open-${r.id}`, "Open", false, () => run("space.select", { id: r.space }));
    if (r.job) return div().flex_none().text_size(TEXT.caption).text_color(t.muted).child("Opening…");
    if (r.checkout)
      return pill(`review-start-${r.id}`, "Start", r.section === "requested", () => requestReviewSpaces([r]));
    return null;
  }

  row(r, t, current) {
    const repo = r.repository.split("/").pop();
    // My last verdict, once it's my turn no longer or I'm working on it.
    const verdict = r.section === "reviewed" || r.space ? VERDICT[r.review] : null;
    const tip = r.space
      ? `Open its space: ${spaces().find((s) => s.id === r.space)?.name ?? ""}`
      : r.checkout || r.job
        ? r.title
        : `No open space has ${r.repository} checked out to make the worktree from.`;
    const fresh = r.section === "requested" && !r.space && !r.job;
    return h_flex()
      .id(`review-${r.id}`)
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
      .child(
        Icon("pull-request", 13).text_color(fresh ? t.accent : r.review === "APPROVED" ? t.done : t.dim),
      )
      .child(
        v_flex()
          .flex_1()
          .min_w(0)
          .gap(1)
          .child(
            div()
              .truncate()
              .text_color(fresh || r.space ? t.foreground : t.muted)
              .when(fresh, (el) => el.font_medium())
              .child(r.title),
          )
          .child(
            h_flex()
              .min_w(0)
              .gap(5)
              .text_size(TEXT.caption)
              .text_color(t.dim)
              .child(
                div()
                  .id(`review-link-${r.id}`)
                  .flex_none()
                  .cursor_pointer()
                  .hover((s) => s.text_color(t.foreground).underline())
                  .on_mouse_up("left", (_e, cx) => {
                    cx.stop_propagation();
                    openOnGitHub(r.url);
                  })
                  .child(`${repo}#${r.number}`),
              )
              .child(div().min_w(0).truncate().child(r.author))
              .when(Boolean(verdict), (el) =>
                el.child(
                  div()
                    .flex_none()
                    .text_color(r.review === "APPROVED" ? t.done : r.review === "CHANGES_REQUESTED" ? t.blocked : t.dim)
                    .child(verdict),
                ),
              ),
          ),
      )
      .child(this.action(r, t) ?? div());
  }

  render(t) {
    const state = reviewsState();
    const list = state?.list ?? [];
    const current = spaces().find((s) => s.active)?.id;
    const body = v_flex().id("reviews-list").flex_1().min_h(0).overflow_y_scrollbar().pb(8);
    if (!state)
      return body.child(div().px(16).py(10).text_color(t.dim).child("Asking GitHub for your reviews…"));
    if (state.error)
      body.child(
        div().px(16).py(6).text_size(TEXT.caption).text_color(t.blocked).whitespace_normal().child(state.error),
      );
    SECTIONS.forEach((section, i) => {
      const rows = list.filter((r) => sectionOf(r) === section.id);
      const folded = Boolean(this.folds[section.id]);
      body.child(
        GroupHeader({
          id: `reviews-${section.id}`,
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
