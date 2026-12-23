// My Sidebar, from munza/herdr-mods' Better Sidebar 3.3.0: spaces, agents, both in one
// block (lists), the agent usage line, a footer, a right panel toggle, the space and group menus with
// their name prompt, the parent picker, the archive confirmation, the ready-to-archive list, the issue links dialog, the Worktrunk new-worktree dialog, and a task's Start menu with its instructions dialog. A layout or overlay puts one copy per block, and `view` picks the part.
import { View } from "gpui-kit";
import { props } from "herdr";
import { Spaces } from "./views/spaces.js";
import { Agents } from "./views/agents.js";
import { Lists } from "./views/lists.js";
import { Footer } from "./views/footer.js";
import { PanelToggle } from "./views/panel-toggle.js";
import { SpaceMenu } from "./views/space-menu.js";
import { GroupPrompt } from "./views/group-prompt.js";
import { SpacePicker } from "./views/space-picker.js";
import { ArchiveConfirm } from "./views/archive-confirm.js";
import { ArchiveReady } from "./views/archive-ready.js";
import { WorktreeNew } from "./views/worktree-new.js";
import { IssueLink } from "./views/issue-link.js";
import { TaskStart } from "./views/task-start.js";
import { Breadcrumb } from "./views/breadcrumb.js";
import { Status } from "./views/status.js";
import { Usage } from "./views/usage.js";

const PARTS = {
  lists: Lists,
  agents: Agents,
  footer: Footer,
  "panel-toggle": PanelToggle,
  "space-menu": SpaceMenu,
  "group-menu": SpaceMenu,
  "tab-menu": SpaceMenu,
  "task-menu": SpaceMenu,
  "group-prompt": GroupPrompt,
  "space-picker": SpacePicker,
  "archive-confirm": ArchiveConfirm,
  "archive-ready": ArchiveReady,
  "worktree-new": WorktreeNew,
  "issue-link": IssueLink,
  "task-start": TaskStart,
  breadcrumb: Breadcrumb,
  status: Status,
  usage: Usage,
};

export default class BetterSidebar extends View {
  init(given, cx) {
    const Part = PARTS[props()?.view] ?? Spaces;
    this.part = new Part();
    this.part.init(given, cx);
  }

  render(cx) {
    return this.part.render(cx);
  }
}
