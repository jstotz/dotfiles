// The spaces ready to archive (git/ready.js), each with a checkbox, and Archive for
// the checked ones. A space whose archive would lose work (uncommitted changes,
// unpushed commits) starts unchecked. Opened from the footer's count, the palette,
// or `my-sidebar.archive-ready`. Archives run one at a time (git/archive.js).
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { props, closeOverlay, openOverlay, shared, theme } from "herdr";
import { isArchiving, requestArchives } from "../git/archive.js";
import { READY_KEY } from "../git/ready.js";
import { TEXT, Icon } from "./ui.js";

export const readyList = () => (shared(READY_KEY) ?? []).filter((r) => !isArchiving(r.space));

export function openArchiveReady() {
  const n = Math.max(readyList().length, 1);
  openOverlay({
    mod: "my-sidebar",
    kind: "dialog",
    width: 480,
    height: Math.min(600, 170 + 62 * n),
    props: { view: "archive-ready" },
  });
}

export class ArchiveReady {
  init(_props, cx) {
    this.off = new Set(readyList().filter((r) => r.warnings.length).map((r) => r.space));
    this.handle = cx.focus_handle();
    this.handle.focus();
    cx.timer.after(300, () => this.handle.focus());
  }

  picked() {
    return readyList().filter((r) => !this.off.has(r.space));
  }

  archive() {
    const picked = this.picked();
    if (picked.length) requestArchives(picked);
    closeOverlay(props()?.overlay);
  }

  row(r, t) {
    const on = !this.off.has(r.space);
    return h_flex()
      .id(`ready-${r.space}`)
      .px(8)
      .py(7)
      .gap(10)
      .items_start()
      .rounded(7)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => {
        if (!this.off.delete(r.space)) this.off.add(r.space);
        cx.notify();
      })
      .child(
        h_flex()
          .mt(2)
          .size(15)
          .flex_none()
          .items_center()
          .justify_center()
          .rounded(4)
          .border_1()
          .border_color(on ? t.accent : t.dim)
          .when(on, (el) => el.bg(t.accent).text_color(t.chrome).child(Icon("check", 11))),
      )
      .child(
        v_flex()
          .flex_1()
          .min_w(0)
          .gap(2)
          .child(div().truncate().font_medium().text_color(t.foreground).child(r.name))
          .child(div().truncate().text_size(TEXT.label).text_color(t.muted).child(r.reason))
          .when(r.warnings.length > 0, (el) =>
            el.child(div().text_size(TEXT.label).text_color(t.blocked).child(`Would lose ${r.warnings.join(" and ")}`)),
          ),
      );
  }

  button(id, label, primary, enabled, onClick, t) {
    return div()
      .id(id)
      .px(12)
      .h(28)
      .flex()
      .items_center()
      .rounded(6)
      .when(enabled, (el) => el.cursor_pointer().on_click(onClick))
      .when(!enabled, (el) => el.opacity(0.5))
      .when(primary, (el) => el.bg(t.blocked).text_color("#ffffff").when(enabled, (e) => e.hover((s) => s.opacity(0.9))))
      .when(!primary, (el) => el.border(1).border_color(t.border).text_color(t.foreground).hover((s) => s.bg(t.hover)))
      .child(label);
  }

  render() {
    const t = theme();
    const p = props() ?? {};
    const list = readyList();
    const n = this.picked().length;
    return v_flex()
      .id("archive-ready")
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape") closeOverlay(p.overlay);
        else if (e.key === "enter") this.archive();
        else return;
        cx.stop_propagation();
      })
      .size_full()
      .p(16)
      .gap(10)
      .bg(t.popover)
      .text_size(TEXT.body)
      .child(div().font_semibold().text_color(t.foreground).child("Ready to archive"))
      .child(
        div()
          .text_color(t.muted)
          .child(
            list.length
              ? "Their agents and terminals stop, and each worktree is archived and removed, one at a time."
              : "No space is ready to archive.",
          ),
      )
      .child(
        v_flex()
          .id("archive-ready-list")
          .flex_1()
          .min_h(0)
          .overflow_y_scrollbar()
          .children(list.map((r) => this.row(r, t))),
      )
      .child(
        h_flex()
          .gap(8)
          .justify_end()
          .child(this.button("archive-ready-cancel", "Cancel", false, true, () => closeOverlay(p.overlay), t))
          .child(
            this.button("archive-ready-ok", n ? `Archive ${n}` : "Archive", true, n > 0, () => this.archive(), t),
          ),
      );
  }
}
