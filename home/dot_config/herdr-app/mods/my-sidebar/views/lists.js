// Spaces and agents in one block. Combined (the default): tabs for Spaces, with
// each space's tabs and agents under it, Agents, and Tasks (the PRs I review and the
// issues assigned to me, with a count of those that have no space: tasks.js), and
// Artifacts (artifacts.js), whose pins show above the spaces, and Automations
// (herdr-automations' panel, automations-panel.js) once it is installed. With
// `combined: false` in the settings: the two lists one above the other, as two blocks
// of this mod would draw them.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { agents, focused, spaces, theme, setAgentOrder, shared, exec, home } from "herdr";
import { Spaces, carry } from "./spaces.js";
import { isArchiving } from "../git/archive.js";
import { Agents } from "./agents.js";
import { Tasks, tasksWaiting } from "./tasks.js";
import { Artifacts } from "./artifacts.js";
import AutomationsPanel, { AUTOMATIONS_KEY } from "./automations-panel.js";
import { TEXT, Badge, Rail, Icon } from "./ui.js";
import { tabFit } from "./tab-fit.js";

const TABS = ["spaces", "agents", "tasks", "artifacts", "automations"];
// `my-sidebar.tasks` and `my-sidebar.all-artifacts` (panel-toggle.js) ask every copy to show a tab through this.
export const SHOW_TAB_KEY = "my-sidebar.show-tab";
// A folded space speaks for its agents: the most urgent one's state.
const RANK = { blocked: 4, done: 3, working: 2, idle: 1 };

export class Lists {
  init(props, cx) {
    this.spaces = new Spaces();
    this.spaces.init(props, cx);
    this.agents = new Agents();
    this.agents.init(props, cx);
    this.tasks = new Tasks(this.spaces);
    this.artifacts = new Artifacts();
    this.artifacts.init(props, cx);
    cx.timer.every(1000, (cx) => {
      if (this.tab === "artifacts") this.artifacts.tick(cx);
    });
    // The Automations tab, a nested copy of the panel, only where the scheduler is
    // installed (run_after_install-herdr-automations.sh). Made at once rather than on
    // first view, so its toasts for failed and missed runs come from any tab.
    this.automations = null;
    this.automationsChecked = false;
    cx.spawn(async (cx) => {
      let installed = false;
      try {
        installed = (await exec(`${home()}/.local/bin/herdr-automations`, ["version"])).code === 0;
      } catch {}
      if (installed) this.automations = cx.new(AutomationsPanel);
      this.automationsChecked = true;
      cx.notify();
    });
    this.shownAsk = shared(SHOW_TAB_KEY)?.at ?? 0;
    const stored = localStorage.getItem("lists.tab");
    const saved = stored === "reviews" ? "tasks" : stored; // Tasks was Reviews
    this.tab = TABS.includes(saved) ? saved : "spaces";
    // Space ID -> folded, for spaces the person folded or opened. Others follow the
    // default: folded when a single agent is all that sits beneath them.
    try {
      this.folds = JSON.parse(localStorage.getItem("lists.folds") ?? "{}");
    } catch {
      this.folds = {};
    }
    if (!this.folds || typeof this.folds !== "object" || Array.isArray(this.folds)) this.folds = {};
  }

  // Rolled up: its tabs, agents and the spaces beneath it hidden. By default only a
  // space whose single agent is all it holds.
  isFolded(w, items, kids) {
    return this.folds[w.id] ?? (!kids && items.length === 1 && Boolean(items[0].a));
  }

  toggleFold(w, folded, cx) {
    this.folds[w.id] = !folded;
    // Forget spaces that closed, so the saved choices don't grow forever.
    const open = new Set(spaces().map((s) => s.id));
    for (const id of Object.keys(this.folds)) if (!open.has(id)) delete this.folds[id];
    localStorage.setItem("lists.folds", JSON.stringify(this.folds));
    cx.notify();
  }

  // The fold chevron. The row selects its space on mouse-up, so stop both presses.
  foldButton(w, folded, t) {
    return div()
      .id(`space-fold-${w.id}`)
      .flex_none()
      .w(15)
      .p(2)
      .rounded(4)
      .text_color(t.dim)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .tooltip(folded ? "Expand" : "Roll up")
      .on_mouse_down("left", (_e, cx) => {
        cx.stop_propagation();
        this.spaces.pressed = null;
        this.spaces.over = null;
      })
      .on_mouse_up("left", (_e, cx) => {
        cx.stop_propagation();
        this.toggleFold(w, folded, cx);
      })
      .child(Icon(`chevron-${folded ? "right" : "down"}`, 11));
  }

  pick(tab, cx) {
    this.tab = tab;
    if (tab === "artifacts") this.artifacts.tick(cx);
    else this.artifacts.input.blur();
    localStorage.setItem("lists.tab", tab);
    cx.notify();
  }

  // Tasks shows only while the sidebar finds review requests or assigned issues (its settings).
  hasTasks() {
    const s = this.spaces.settings;
    return s.pull_request_status && (s.review_requests || s.assigned_issues);
  }

  render() {
    const t = theme();
    const ask = shared(SHOW_TAB_KEY);
    if (ask?.at > this.shownAsk) {
      this.shownAsk = ask.at;
      if (TABS.includes(ask.tab)) this.tab = ask.tab;
    }
    if (this.tab === "tasks" && !this.hasTasks()) this.tab = "spaces";
    // A saved Automations tab waits for the check; without the scheduler it's Spaces.
    if (this.tab === "automations" && this.automationsChecked && !this.automations) this.tab = "spaces";
    const collapsed = this.spaces.collapsed();
    const root = v_flex()
      .id("better-sidebar-lists")
      .size_full()
      .min_h(0)
      .bg(t.chrome)
      .text_size(TEXT.body)
      .on_size_change((size, cx) => {
        const fit = this.fit();
        this.spaces.resized(size, cx);
        if (fit !== this.fit()) cx.notify();
      });
    this.spaces.under = null;
    this.spaces.quiet = null;
    this.spaces.above = null;
    this.spaces.trailing = null;
    this.spaces.leading = null;
    this.spaces.rolledUp = null;
    this.spaces.unroll = null;
    this.spaces.opened = null;
    this.spaces.statusIcon = (status) => this.agents.status(t, { status }, true);
    // The rail has no room for tabs: both lists, as numbers.
    if (!this.spaces.settings.combined || collapsed)
      return root
        .child(
          v_flex()
            .flex_1()
            .min_h(0)
            .child(this.spaces.header(t, collapsed))
            .child(this.spaces.body(t, collapsed)),
        )
        .child(v_flex().flex_1().min_h(0).child(this.agents.render()));

    const view = this.agents.readView();
    root.child(this.tabBar(t, view));
    if (this.tab === "tasks") return root.child(this.tasks.render(t));
    if (this.tab === "artifacts") return root.child(this.artifacts.render());
    if (this.tab === "automations") return root.child(this.automations ?? div());
    if (this.tab !== "spaces") return root.child(this.agents.render({ view, heading: false }));

    // Spaces, each with its tabs and agents beneath in tab order, so rows don't move as
    // their state changes; next-agent keys follow that order.
    const nested = { ...view, sort: { id: "grouped" }, byPriority: false, nested: true };
    const order = [];
    const all = agents();
    // Pinned artifacts go above every space, then pinned agents, in the Agents tab's Pinned group.
    const pinned = view.groups.find((g) => g.id === "pinned");
    const pins = pinned?.members.map((a) => a.address) ?? [];
    order.push(...pins);
    this.spaces.above = () => [...this.artifacts.pinRows(t, focused()?.tab), ...(pinned ? this.agents.groupRows(pinned, 0, view, t) : [])];
    const nest = (lines, row) =>
      h_flex().w_full().min_w(0).children(lines.map((l) => Rail(l))).child(row.flex_1().min_w(0));
    // A space's agents hang from its line; a main space's worktrees come after them,
    // so its line carries on, and a worktree's own agents sit one step further in.
    // Every tab shows, a tab with agents as its agents, any other as itself, but for
    // a pinned artifact's: its pin above stands for it.
    const shownTab = focused()?.tab;
    const pinTabs = this.artifacts.pinTabs();
    const plain = (tab) => !all.some((a) => a.tab === tab.id);
    const itemsOf = (w) =>
      w.tabs.flatMap((tab) =>
        plain(tab)
          ? tab.settled || pinTabs.has(tab.id) ? [] : [{ tab }]
          : all.filter((a) => a.tab === tab.id && !pins.includes(a.address)).map((a) => ({ a })),
      );
    // A space with anything beneath it folds; folded, it shows its agents' state.
    const folded = (w) => this.isFolded(w, itemsOf(w), this.spaces.kidCount(w));
    this.spaces.rolledUp = folded;
    // The breadcrumb's reveal opens a rolled-up space to show what's beneath it.
    this.spaces.unroll = (w) => {
      if (!folded(w)) return;
      this.folds[w.id] = false;
      localStorage.setItem("lists.folds", JSON.stringify(this.folds));
    };
    // Whether rows hang beneath a space: a wrapped one draws its chevron's line down to them.
    this.spaces.opened = (w) => !folded(w) && (itemsOf(w).length > 0 || this.spaces.kidCount(w) > 0);
    this.spaces.trailing = (w) => {
      const items = itemsOf(w);
      const kids = this.spaces.kidCount(w);
      if (!items.length && !kids) return [];
      const rolled = this.isFolded(w, items, kids);
      // Rolled up, a space speaks for everything beneath it.
      const ids = rolled ? this.spaces.descendants(w.id).add(w.id) : new Set([w.id]);
      const mine = all.filter((a) => ids.has(a.space));
      const top = mine.reduce((most, a) => ((RANK[a.status] ?? 0) > (RANK[most] ?? 0) ? a.status : most), null);
      return rolled && top ? [this.agents.status(t, { status: top }, true)] : [];
    };
    // Chevrons at the left, statuses at the right. A space with nothing to fold keeps
    // the chevron's room so names line up; the -4 margin tightens the row's 9px gap.
    this.spaces.leading = (w) => {
      const items = itemsOf(w);
      const kids = this.spaces.kidCount(w);
      if (!items.length && !kids) return [div().w(15).mr(-4).flex_none()];
      return [this.foldButton(w, this.isFolded(w, items, kids), t).mr(-4)];
    };
    this.spaces.under = ({ w, rails, kids }) => {
      const items = itemsOf(w);
      // Hidden agents keep their place for next-agent keys.
      order.push(...items.filter((x) => x.a).map((x) => x.a.address));
      if (folded(w)) return [];
      const before = carry(rails);
      // An archiving space's agents and tabs go dim with it.
      const fade = isArchiving(w.id) ? (el) => el.opacity(0.4) : (el) => el;
      return items.flatMap((x, i) => {
        const last = i === items.length - 1 && !kids;
        const [row, ...subs] = (
          x.a
            ? this.agents.agentWithSubs(x.a, i, nested, t)
            : [this.agents.tabRow(w, x.tab, x.tab.id === shownTab, t)]
        ).map(fade);
        return [nest([...before, last ? "└" : "├"], row), ...subs.map((s) => nest([...before, last ? "" : "│"], s))];
      });
    };
    // One row lit: a space whose focused agent or tab shows beneath it leaves it to that row.
    // A folded space keeps the fill: what's focused beneath it isn't drawn.
    // Neither does one showing a pinned artifact: its pin is lit.
    this.spaces.quiet = (w) =>
      w.tabs.some((tab) => tab.id === shownTab && pinTabs.has(tab.id)) ||
      !folded(w) &&
      (all.some((a) => a.space === w.id && a.focused) || w.tabs.some((tab) => tab.id === shownTab && plain(tab)));
    const body = this.spaces.body(t, false);
    setAgentOrder(order);
    return root.child(body);
  }

  // Tabs side by side from the left, the picked one filled.
  tabBar(t, view) {
    const waiting = this.hasTasks() ? tasksWaiting() : { count: 0, urgent: false };
    // Agents waiting on me tint the Agents badge, which keeps the total; failing that,
    // agents that finished while I wasn't looking tint it the done color.
    const all = agents();
    const needed = all.filter((a) => a.status === "blocked").length;
    const unseen = all.filter((a) => a.status === "done").length;
    const agentsTint = needed ? t.blocked : unseen ? t.done : null;
    // Finished runs I haven't opened, tinted like Agents: failed ones first.
    const runs = shared(AUTOMATIONS_KEY) ?? { unread: 0, failed: 0 };
    const runsTint = runs.failed ? t.blocked : runs.unread ? t.done : null;
    const fit = this.fit();
    const agentsTip = needed
      ? `${needed} ${needed === 1 ? "agent needs" : "agents need"} you`
      : `${unseen} ${unseen === 1 ? "agent" : "agents"} finished`;
    const tab = (id, label, count, alert = false, tint = null) =>
      h_flex()
        .id(`lists-tab-${id}`)
        .px(fit.pad)
        .h(24)
        .gap(5)
        .justify_center()
        .items_center()
        .rounded(6)
        .cursor_pointer()
        .text_size(TEXT.label)
        .font_medium()
        .text_color(this.tab === id ? t.foreground : t.dim)
        .when(this.tab === id, (el) => el.bg(t.selected))
        .when(this.tab !== id, (el) => el.hover((s) => s.bg(t.hover).text_color(t.foreground)))
        .on_click((_e, cx) => this.pick(id, cx))
        .child(label)
        // The count badge the group headers use; filled when it asks for attention.
        .when(count !== null && !alert, (el) =>
          el.child(tint ? Badge(count).border_color(tint).text_color(tint) : Badge(count)),
        )
        .when(alert, (el) =>
          el.child(
            div()
              .flex_none()
              .px(5)
              .py(1)
              .rounded(4)
              .bg(t.accent)
              .text_color(t.chrome)
              .text_size(TEXT.badge)
              .font_semibold()
              .child(String(count)),
          ),
        );
    return h_flex()
      .px(8)
      .pt(6)
      .pb(6)
      .mb(4)
      .border_b(1)
      .border_color(t.border)
      .flex_none()
      .gap(6)
      .items_center()
      .child(
        h_flex()
          .flex_1()
          .gap(2)
          .child(tab("spaces", "Spaces", null))
          .child(
            tab("agents", "Agents", view.count, false, agentsTint).when(Boolean(agentsTint), (el) =>
              el.tooltip(agentsTip),
            ),
          )
          // Filled while a review request waits: someone's blocked on me.
          .when(this.hasTasks(), (el) =>
            el.child(tab("tasks", "Tasks", waiting.count || null, waiting.urgent)),
          )
          // A dot while a pinned file has changes I haven't seen.
          .child(
            fit.artifacts
              ? tab("artifacts", "Artifacts", null).when(this.artifacts.hasUnseen(), (el) =>
                  el.child(div().size(6).flex_none().rounded(3).bg(t.accent)),
                )
              : this.iconTab(t, "artifacts", "file", "Artifacts", this.artifacts.hasUnseen() ? t.accent : null),
          )
          .when(Boolean(this.automations), (el) =>
            el.child(
              fit.automations
                ? tab("automations", "Automations", runs.unread || null, false, runsTint)
                : this.iconTab(t, "automations", "clock", runs.unread ? `Automations: ${runs.unread} not opened` : "Automations", runsTint),
            ),
          ),
      )
      .child(
        this.tab === "spaces"
          ? this.spaces.newSpaceButton()
          : this.tab === "tasks"
            ? this.tasks.refreshButton(t)
            : this.tab === "artifacts"
              ? this.artifacts.refreshButton(t)
              : this.tab === "automations"
                ? div() // the panel has its own header and +
                : this.agents.sortMenu(),
      );
  }

  fit() {
    return tabFit(this.spaces.width ?? Infinity, Boolean(this.automations));
  }

  // A tab whose title doesn't fit: its icon, with a dot in place of a badge.
  iconTab(t, id, icon, label, dot) {
    const on = this.tab === id;
    return h_flex()
      .id(`lists-tab-${id}`)
      .relative()
      .flex_none()
      .size(24)
      .justify_center()
      .items_center()
      .rounded(6)
      .cursor_pointer()
      .tooltip(label)
      .accessibility_label(label)
      .text_color(on ? t.foreground : t.dim)
      .when(on, (el) => el.bg(t.selected))
      .when(!on, (el) => el.hover((s) => s.bg(t.hover).text_color(t.foreground)))
      .on_click((_e, cx) => this.pick(id, cx))
      .child(Icon(icon, 13))
      .when(Boolean(dot), (el) => el.child(div().absolute().top(3).right(3).size(6).rounded(3).bg(dot)));
  }
}
