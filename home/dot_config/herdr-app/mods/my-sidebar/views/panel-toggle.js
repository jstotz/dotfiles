// The button that hides and shows the right panel, in its own small block beside
// the tab bar, and the key command that does the same. Also `editor` (cmd-e):
// with the Changes tab showing, My Review opens its file in the tab's nvim;
// otherwise My Files' cmd-e (the Files tab with the tab's nvim). And `review` (cmd-r):
// opens the panel on the Changes tab with My Review holding the keyboard, or,
// when it holds the keyboard already, hides the panel again. And `prs` (cmd-g):
// the Branch PR tab, shown or hidden; `issues` and `artifacts` likewise for My Issues
// and My Artifacts. And `archive-ready`: the list of spaces ready to archive. And
// `tasks`: the sidebar's Tasks tab; `all-artifacts`: its Artifacts tab; `automations`: its Automations tab. And `link-issues`: the space on screen's Link
// issues dialog. And `start-task:<id>:<link>`: Start for any PR or issue, from
// my-sidebar-tasks (git/start.js). And `issues-changed`: an issue was linked or
// unlinked outside Herdr (my-sidebar-issues), so the sidebar reads the links again.
// And `closed-panes`: my-reopen's history of closed panes and tabs.
import { h_flex } from "gpui-base";
import { theme, run, props, layout, nextCommand, setShared, spaces } from "herdr";
import { findNode } from "./find-node.js";
import { IconButton } from "./ui.js";
import { openArchiveReady } from "./archive-ready.js";
import { openClosedHistory } from "./footer.js";
import { linkIssues } from "./space-menu.js";
import { fileStartRequest } from "../git/start.js";
import { SHOW_TAB_KEY } from "./lists.js";
import { ISSUE_LINKS_KEY } from "../git/issues.js";

export class PanelToggle {
  init(_props, cx) {
    cx.spawn(async (cx) => {
      for (;;) {
        const command = await nextCommand();
        if (command === "toggle-panel") this.toggle();
        else if (command === "editor") this.editor();
        else if (command === "review") await this.review(cx);
        else if (command === "prs") this.tab("pull-requests");
        else if (command === "artifacts") this.tab("artifacts");
        else if (command === "issues") this.tab("issues");
        else if (command === "archive-ready") openArchiveReady();
        else if (command === "closed-panes") openClosedHistory();
        else if (command === "tasks") setShared(SHOW_TAB_KEY, { tab: "tasks", at: Date.now() });
        else if (command === "all-artifacts") setShared(SHOW_TAB_KEY, { tab: "artifacts", at: Date.now() });
        else if (command === "automations") setShared(SHOW_TAB_KEY, { tab: "automations", at: Date.now() });
        else if (command.startsWith("start-task:")) fileStartRequest(command);
        else if (command === "link-issues") {
          const space = spaces().find((s) => s.active);
          if (space) linkIssues(space.id);
        } else if (command === "issues-changed") setShared(ISSUE_LINKS_KEY, Date.now());
      }
    });
  }

  panel() {
    return findNode(layout(), props()?.target ?? "panel");
  }

  // Hide the container, not its active child, so reopening keeps the selection.
  toggle() {
    const panel = this.panel();
    if (panel) run("layout.toggle", { id: panel.id });
  }

  editor() {
    const panel = this.panel(), stack = findNode(layout(), "panel-body");
    if (panel && !panel.hidden && stack?.active === "changes") run("my-review.edit");
    else run("mod.open", { name: "my-files" });
  }

  // A panel tab by its block id: shown, or hidden when it's already showing.
  tab(id) {
    const panel = this.panel(), stack = findNode(layout(), "panel-body");
    if (!panel || !findNode(layout(), id)) return;
    if (!panel.hidden && stack?.active === id) return run("layout.hide", { id: panel.id });
    run("layout.select", { stack: "panel-body", child: id });
    if (panel.hidden) run("layout.show", { id: panel.id });
  }

  async review(cx) {
    const panel = this.panel(), stack = findNode(layout(), "panel-body");
    if (panel && !panel.hidden && stack?.active === "changes") return run("my-review.toggle-focus");
    if (panel?.hidden) run("layout.show", { id: panel.id });
    run("layout.select", { stack: "panel-body", child: "changes" });
    // The panel's mod starts running once shown: give it a moment before asking it.
    await cx.sleep(150);
    run("my-review.focus");
  }

  render() {
    const t = theme();
    const panel = this.panel();
    const bar = h_flex()
      .id("panel-toggle-bar")
      .size_full()
      .pr(10)
      .items_center()
      .justify_end()
      .bg(t.chrome)
      .border_b(1)
      .border_color(t.border);
    if (!panel) return bar;
    return bar.child(
      IconButton({
        id: "panel-toggle",
        icon: "panel-right",
        label: panel.hidden ? "Show sidebar" : "Hide sidebar",
        iconSize: 16,
        muted: panel.hidden,
        onClick: () => this.toggle(),
      }),
    );
  }
}
