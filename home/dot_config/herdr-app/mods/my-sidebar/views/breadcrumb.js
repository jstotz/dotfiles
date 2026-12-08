// The breadcrumb row above the tab bar: where the selected terminal is, outermost
// first. The space's place in the sidebar (machine, groups, the spaces it hangs
// beneath) comes from the spaces list (spaces.js publishTrail); then the space
// itself, its tab when the tab bar cuts its name short, and the focused pane when
// it says more than the tab. A click scrolls the sidebar to that crumb's row: the
// space's, its group's heading or its machine's; a tab or pane, the space's.
import { div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { spaces, panes, shared, setShared, run, theme, layout, window, settings } from "herdr";
import { tabLabel, tabLead, liveTitle } from "../shared.js";
import { TEXT, Icon } from "./ui.js";
import { findNode } from "./find-node.js";
import { avatarTile, REVEAL_KEY } from "./spaces.js";
import { SHOW_TAB_KEY } from "./lists.js";
import { textWidth } from "./fit.js";

// How my-tabs draws a tab's name: past this width it's cut short.
const TAB_TEXT = 12.8;
const TAB_MAX = 170;

const ICONS = { machine: "server", group: "layers", worktree: "branch" };

export class Breadcrumb {
  init() {}

  // The space's crumbs: the published trail when it ends at this space, else its name.
  spaceCrumbs(space) {
    const trail = shared("my-sidebar.active-trail");
    if (Array.isArray(trail) && trail.at(-1)?.id === space.id) return trail;
    return [{ kind: "space", label: space.name, id: space.id }];
  }

  crumbs() {
    const space = spaces().find((s) => s.active);
    if (!space) return [];
    const out = [...this.spaceCrumbs(space)];
    const tab = space.tabs?.find((t) => t.active);
    if (!tab) return out;
    // The tab bar below already shows the tab: name it here only when it's cut short
    // there. The focused pane follows when it says more: one of several, or a
    // title the tab's name doesn't already hold.
    const all = panes();
    const lead = tabLead(tab, all);
    const tabText = tabLabel(tab, lead);
    const cut = textWidth(tabText, TAB_TEXT) > TAB_MAX;
    if (cut) out.push({ kind: "tab", label: tabText, id: tab.id, program: lead?.program, status: tab.status });
    const pane = all.find((p) => p.tab === tab.id && p.focused);
    if (pane) {
      const label = pane.name || liveTitle(pane) || pane.program?.name || pane.title || "Terminal";
      const several = all.filter((p) => p.tab === tab.id).length > 1;
      const more = several || !tabText.includes(label);
      if (more && !(cut && label === tabText))
        out.push({ kind: "pane", label, id: pane.pane, program: pane.program, status: pane.status });
    }
    return out;
  }

  // Room for the macOS window buttons once the sidebar no longer covers them (as my-tabs).
  leftPadding() {
    const root = layout();
    const sidebar = findNode(root, "sidebar");
    const w = window();
    return w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && root?.traffic_lights
      ? Math.max(14, (root.traffic_lights[0] + 64) / settings().zoom - (sidebar?.hidden ? 0 : (sidebar?.size?.px ?? 0)))
      : 14;
  }

  // The sidebar's spaces list, shown and on the Spaces tab, scrolls to the crumb's row.
  reveal(c, crumbs) {
    const at = Date.now();
    // The spaces from the top down to the crumb's row, which unfold to show it.
    const spaceIds = (list) => list.filter((k) => k.kind === "space" || k.kind === "worktree").map((k) => k.id);
    const before = crumbs.slice(0, crumbs.indexOf(c));
    let key, path;
    if (c.kind === "machine") [key, path] = [`machine:${c.id}`, []];
    else if (c.kind === "group") [key, path] = [`group-of:${c.member}`, [...spaceIds(before), c.member]];
    else if (c.kind === "space" || c.kind === "worktree") [key, path] = [`space:${c.id}`, [...spaceIds(before), c.id]];
    else {
      path = spaceIds(crumbs);
      key = `space:${path.at(-1)}`;
    }
    const machine = crumbs.find((k) => k.kind === "machine")?.id ?? null;
    if (findNode(layout(), "sidebar")?.hidden) run("layout.show", { id: "sidebar" });
    setShared(SHOW_TAB_KEY, { tab: "spaces", at });
    setShared(REVEAL_KEY, { at, key, machine, path });
  }

  crumb(c, i, last, t, crumbs) {
    const program = c.program;
    const lead =
      c.kind === "tab" || c.kind === "pane"
        ? program?.icon
          ? program.tint
            ? svg(program.icon).size(13).flex_none().text_color(t.muted)
            : image(program.icon).size(13).flex_none()
          : null
        : c.kind === "space"
          ? avatarTile(c.label, c.color, c.icon, t, 16)
          : ICONS[c.kind]
            ? Icon(ICONS[c.kind], 12).flex_none().text_color(t.dim)
            : null;
    return h_flex()
      // By place: two groups on the trail can share a name.
      .id(`crumb-${i}`)
      .min_w(0)
      .flex_shrink(last ? 0 : 1)
      .gap(5)
      .items_center()
      .text_color(last ? t.foreground : t.muted)
      .when(last, (el) => el.font_medium())
      .rounded(5)
      .px(4)
      .mx(-4)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click(() => this.reveal(c, crumbs))
      .tooltip(`${c.label}\nClick to show in the sidebar`)
      .when(Boolean(lead), (el) => el.child(lead))
      .child(div().min_w(0).truncate().child(c.label))
      .when(c.status === "working", (el) =>
        el.child(svg("mods/workspace-chrome/spinner.svg").size(11).flex_none().text_color(t.working).spin(900)),
      )
      .when(c.status === "blocked" || c.status === "done", (el) => el.child(div().size(6).rounded(3).flex_none().bg(t[c.status])));
  }

  render() {
    const t = theme();
    const crumbs = this.crumbs();
    const items = [];
    crumbs.forEach((c, i) => {
      if (i) items.push(div().flex_none().text_color(t.dim).child("›"));
      items.push(this.crumb(c, i, i === crumbs.length - 1, t, crumbs));
    });
    return h_flex()
      .size_full()
      .min_w(0)
      .pl(this.leftPadding())
      .pr(14)
      .gap(7)
      .items_center()
      .overflow_hidden()
      .bg(t.chrome)
      .border_b(1)
      .border_color(t.border)
      .text_size(TEXT.small)
      .children(items);
  }
}
