// Right-click menus, opened as popups: a space's (Herdr's own items plus moving it
// between groups, pinning it and linking issues to its branch), a group heading's (rename, reorder, delete)
// a tab's under its space (rename, close), and a task's Start menu (tasks.js).
// ↑/↓ move, Enter runs, Esc closes.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { run, props, closeOverlay, openOverlay, theme, spaces, panes, exec, setShared } from "herdr";
import { spaceGroups, DEFAULT_GROUP, REOPEN_KEY } from "../git/groups.js";
import { spaceFolder } from "../git/checkouts.js";
import { isArchiving } from "../git/archive.js";
import { TEXT, Icon } from "./ui.js";
import { startWithInstructions } from "./task-start.js";

// A space's checkout: "main" (a repo's own), "linked" (a worktree), or null.
async function checkout(folder, on) {
  const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd: folder, on });
  const common = await exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], {
    cwd: folder,
    on,
  });
  if (top.code !== 0 || common.code !== 0) return null;
  return common.stdout.trim() === `${top.stdout.trim()}/.git` ? "main" : "linked";
}

// The group name prompt, as its own popup.
function prompt(props) {
  openOverlay({ mod: "my-sidebar", kind: "dialog", width: 360, height: 130, props: { view: "group-prompt", ...props } });
}

// A tab row's menu, agent or not (agents.js).
export function tabMenu(tab, space) {
  openOverlay({ mod: "my-sidebar", kind: "popup", width: 180, height: 120, props: { view: "tab-menu", tab, space } });
}

function pickParent(space) {
  openOverlay({ mod: "my-sidebar", kind: "dialog", width: 380, height: 460, props: { view: "space-picker", space } });
}

// The issues its branch works on (issue-link.js).
export function linkIssues(space) {
  openOverlay({ mod: "my-sidebar", kind: "dialog", width: 460, height: 480, props: { view: "issue-link", space } });
}

// Through Worktrunk, so the repository's hooks run (worktree-new.js).
function newWorktree(space) {
  openOverlay({ mod: "my-sidebar", kind: "dialog", width: 440, height: 190, props: { view: "worktree-new", space } });
}

export function confirmArchive(id) {
  const space = spaces().find((s) => s.id === id);
  const folder = space && spaceFolder(space, panes());
  if (!folder) return;
  openOverlay({
    mod: "my-sidebar",
    kind: "dialog",
    width: 400,
    height: 160,
    props: { view: "archive-confirm", space: id, folder, name: space.name },
  });
}

function worktreeDialog(args) {
  openOverlay({
    mod: "worktree",
    kind: "dialog",
    ...(args.action === "open" ? { width: 560, height: 480 } : { width: 440, height: 260 }),
    props: args,
  });
}

export class SpaceMenu {
  init(_props, cx) {
    this.at = 0;
    this.git = null;
    this.handle = cx.focus_handle();
    this.handle.focus();
    spaceGroups.start(cx);
    const p = props();
    const space = p?.view === "space-menu" && spaces().find((s) => s.id === p.space);
    const folder = space && spaceFolder(space, panes());
    if (folder)
      cx.spawn(async (cx) => {
        this.git = await checkout(folder, space.machine).catch(() => null);
        cx.notify();
      });
  }

  // [label, icon, action, divider before]
  items() {
    const p = props() ?? {};
    if (p.view === "tab-menu") return this.tabItems(p.tab, p.space);
    if (p.view === "task-menu") return [["Start with instructions…", "square-pen", () => startWithInstructions(p.item)]];
    return p.view === "group-menu" ? this.groupItems(p.group) : this.spaceItems(p.space);
  }

  // Herdr renames a tab in its tab bar, so the tab is shown first.
  tabItems(id, space) {
    return [
      [
        "Rename",
        "square-pen",
        () => {
          run("space.select", { id: space });
          run("tab.select", { id });
          run("tab.rename", { id });
        },
      ],
      ["Close", "x", () => run("tab.close", { id }), true],
    ];
  }

  // A closed pinned space, listed so it can come back.
  closedItems(id) {
    const save = (promise) => promise.catch((e) => console.warn(`my-sidebar groups: ${e.message}`));
    return [
      ["Reopen", "refresh", () => setShared(REOPEN_KEY, { id, at: Date.now() })],
      ["Unpin", "pin-off", () => save(spaceGroups.setPinned(id, false))],
    ];
  }

  spaceItems(id) {
    if (!spaces().some((s) => s.id === id)) return this.closedItems(id);
    const group = spaceGroups.groupOf(id);
    const others = spaceGroups.names().filter((name) => name !== group?.name);
    const save = (promise) => promise.catch((e) => console.warn(`my-sidebar groups: ${e.message}`));
    return [
      ["Rename", "square-pen", () => run("space.rename", { id })],
      ...(this.git
        ? [
            ["New worktree", "git-branch", () => newWorktree(id)],
            ["Open worktree", "git-branch", () => worktreeDialog({ space: id, action: "open" })],
            ["Link issues…", "issue", () => linkIssues(id)],
          ]
        : []),
      ...(this.git === "linked"
        ? [
            ["Remove worktree", "git-branch", () => worktreeDialog({ space: id, action: "remove" })],
            ...(isArchiving(id) ? [] : [["Archive worktree…", "archive", () => confirmArchive(id)]]),
          ]
        : []),
      ...others.map((name, n) => [
        `Move to ${name}`,
        "layers",
        () => save(spaceGroups.assign(id, name)),
        n === 0,
      ]),
      ...(group ? [[`Move to ${DEFAULT_GROUP}`, "layers", () => save(spaceGroups.assign(id, null)), !others.length]] : []),
      ["New group…", "plus", () => prompt({ mode: "new", space: id }), !others.length && !group],
      spaceGroups.isPinned(id)
        ? [group ? `Unpin from ${group.name}` : "Unpin", "pin-off", () => save(spaceGroups.setPinned(id, false))]
        : [group ? `Pin in ${group.name}` : "Pin", "pin", () => save(spaceGroups.setPinned(id, true))],
      ["Set parent…", "git-branch", () => pickParent(id), true],
      ...(spaceGroups.parentOf(id)
        ? [["Remove parent", "x", () => save(spaceGroups.nest(id, null))]]
        : []),
      ["Close", "x", () => run("space.close", { id }), true],
    ];
  }

  groupItems(name) {
    const save = (promise) => promise.catch((e) => console.warn(`my-sidebar groups: ${e.message}`));
    const names = spaceGroups.names();
    const at = names.indexOf(name);
    return [
      ["Rename…", "square-pen", () => prompt({ mode: "rename", group: name })],
      ...(at > 0 ? [["Move up", "chevron-up", () => save(spaceGroups.move(name, -1))]] : []),
      ...(at >= 0 && at < names.length - 1 ? [["Move down", "chevron-down", () => save(spaceGroups.move(name, 1))]] : []),
      [`Delete (spaces go to ${DEFAULT_GROUP})`, "x", () => save(spaceGroups.remove(name)), true],
    ];
  }

  // Runs the item, then closes the menu. Not the other way round: closing a popup
  // ends its copy's tasks, so a group change saving after it would be cut off.
  choose(i) {
    const item = this.items()[i];
    if (!item || this.choosing) return;
    this.choosing = true;
    Promise.resolve(item[2]()).finally(() => closeOverlay(props()?.overlay));
  }

  render() {
    const t = theme();
    const list = this.items();
    return v_flex()
      .id("my-sidebar-menu")
      .track_focus(this.handle)
      .w_full()
      .min_h(0)
      .p(5)
      .bg(t.popover)
      .text_size(TEXT.menu)
      .on_key_down((e, cx) => {
        if (e.key === "down") this.at = (this.at + 1) % list.length;
        else if (e.key === "up") this.at = (this.at + list.length - 1) % list.length;
        else if (e.key === "enter") this.choose(this.at);
        else if (e.key === "escape") closeOverlay(props().overlay);
        else return;
        cx.notify();
      })
      .children(
        list.map(([label, icon, , divided], i) =>
          v_flex()
            .when(i > 0 && Boolean(divided), (el) => el.child(div().mx(7).my(4).h(1).bg(t.border)))
            .child(
              h_flex()
                .id(`mi-${i}`)
                .h(31)
                .px(8)
                .gap(9)
                .rounded(7)
                .items_center()
                .text_color(t.foreground)
                .when(i === this.at, (el) => el.bg(t.selected))
                // The pointer moves the selection, so one row is lit, in the selection's
                // fill: t.hover is too faint against the popover.
                .hover((s) => s.bg(t.selected))
                .on_hover((hovered, cx) => {
                  if (!hovered || this.at === i) return;
                  this.at = i;
                  cx.notify();
                })
                .on_click(() => this.choose(i))
                .child(Icon(icon, 14).text_color(t.muted))
                .child(div().flex_1().truncate().child(label)),
            ),
        ),
      );
  }
}
