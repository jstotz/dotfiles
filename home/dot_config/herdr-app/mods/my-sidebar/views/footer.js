// The sidebar's last line: Settings, Mod settings, Add machine and Closed panes (the
// my-reopen mod's history dialog) as icons. Herdr's
// own footer gives each a labelled row, which costs twice the height. Mod settings
// opens Better Config, and shows only when that mod is installed. At the right,
// how many spaces are ready to archive (a click lists them: archive-ready.js), and
// Micro (the micro mod's agent, which lives outside every space) and its status;
// a click summons it. While a reply of Micro's is unread (the micro mod's
// attention.js) it reads "Micro replied", "Micro asks" or "Micro needs you".
import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { theme, run, updates, readTextFile, appHome, terminals, openOverlay, shared } from "herdr";
import { Icon, SIZE } from "./ui.js";
import { readyList, openArchiveReady } from "./archive-ready.js";

// The my-reopen mod's history of closed panes, to browse and restore.
export const openClosedHistory = () =>
  openOverlay({ mod: "my-reopen", kind: "dialog", width: 960, height: 620, props: { view: "history" } });

export class Footer {
  init(_given, cx) {
    this.hasConfig = false;
    // shortcut: checked once, so installing Better Config shows the button after the next reload.
    readTextFile(`${appHome()}/mods/better-config/mod.json`)
      .then((raw) => {
        this.hasConfig = raw !== null;
        cx?.notify();
      })
      .catch(() => {});
  }

  button(id, label, action, t, icons) {
    return h_flex()
      .id(id)
      .h(SIZE.icon)
      .px(6)
      .gap(3)
      .flex_none()
      .items_center()
      .rounded(6)
      .text_color(t.muted)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .accessibility_label(label)
      .tooltip(label)
      .on_click(action)
      .children(icons);
  }

  // Micro's state: its terminal's status word, or "off" when it isn't running.
  micro(t) {
    const term = terminals().find((x) => x.name === "micro" && x.state === "live");
    const status = term ? (term.status ?? "idle") : "off";
    const mark =
      status === "working"
        ? Icon("spinner", 12).text_color(t.working).spin(900)
        : div()
            .size(8)
            .rounded_full()
            .flex_none()
            .when(status === "blocked" || status === "done", (el) => el.bg(status === "blocked" ? t.blocked : t.done))
            .when(status === "idle" || status === "off", (el) => el.border_1().border_color(status === "off" ? t.dim : t.muted));
    const words = { working: "working", blocked: "needs you", done: "done", idle: "idle", off: "not running" };
    const unread = shared("micro.unread");
    const label = unread ? { answer: "Micro replied", question: "Micro asks", blocked: "Micro needs you" }[unread.kind] : "Micro";
    const tint = unread && (unread.kind === "answer" ? t.done : t.blocked);
    return h_flex()
      .id("micro")
      .h(SIZE.icon)
      .px(8)
      .gap(6)
      .flex_none()
      .items_center()
      .rounded(6)
      .text_size(12)
      .text_color(status === "blocked" || unread ? t.foreground : t.muted)
      .when(!!unread, (el) => el.bg(tint + "26"))
      .cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .tooltip(unread ? `${label}: ${unread.headline} (cmd-k)` : `Micro: ${words[status] ?? status} (cmd-k)`)
      .on_click(() => run("micro.show"))
      .child(label)
      .child(mark);
  }

  // Spaces ready to archive: their count, or nothing when there are none.
  ready(t) {
    const n = readyList().length;
    if (!n) return null;
    return h_flex()
      .id("archive-ready-count")
      .h(SIZE.icon)
      .px(7)
      .gap(5)
      .flex_none()
      .items_center()
      .rounded(6)
      .text_size(12)
      .text_color(t.done)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .tooltip(n === 1 ? "1 space ready to archive" : `${n} spaces ready to archive`)
      .on_click(() => openArchiveReady())
      .child(Icon("archive", 13))
      .child(String(n));
  }

  render() {
    const t = theme();
    const ready = this.ready(t);
    const updateDot = updates().app.ready ? [div().size(6).rounded_full().bg(t.accent)] : [];
    return h_flex()
      .id("sidebar-footer")
      .size_full()
      .px(8)
      .gap(2)
      .items_center()
      .bg(t.chrome)
      .border_t(1)
      .border_color(t.border)
      .child(
        this.button("settings", "Settings", () => run("app.settings"), t, [
          Icon("settings"),
          ...updateDot,
        ]),
      )
      .when(this.hasConfig, (el) =>
        el.child(
          this.button("mod-settings", "Mod settings", () => run("mod.open", { name: "better-config" }), t, [
            Icon("sliders"),
          ]),
        ),
      )
      .child(
        this.button("machine", "Add machine", () => run("mod.open", { name: "machine-add" }), t, [
          Icon("plus", 12),
          Icon("server"),
        ]),
      )
      .child(this.button("closed-history", "Closed panes", openClosedHistory, t, [Icon("history")]))
      .child(div().flex_1())
      .when(Boolean(ready), (el) => el.child(ready))
      .child(this.micro(t));
  }
}
