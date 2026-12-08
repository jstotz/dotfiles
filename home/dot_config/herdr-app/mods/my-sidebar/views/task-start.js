// Start with instructions: the Tasks tab's Start (tasks.js), with my words for this
// task added under the review or issue prompt (git/work-spaces.js). Cmd-enter starts,
// Esc cancels.
import { div } from "gpui-kit";
import { v_flex, h_flex, TextareaState, Textarea } from "gpui-base";
import { props, closeOverlay, openOverlay, theme } from "herdr";
import { requestSpaces } from "../git/work-spaces.js";
import { TEXT } from "./ui.js";

/** Opens the dialog for one task row (with its kind and checkout). */
export function startWithInstructions(item) {
  openOverlay({ mod: "my-sidebar", kind: "dialog", width: 520, height: 300, props: { view: "task-start", item } });
}

export class TaskStart {
  init(_props, cx) {
    const item = props()?.item;
    this.input = TextareaState.new({
      placeholder: item?.kind === "issue" ? "What should Claude know before planning?" : "What should Claude focus on?",
      rows: 7,
    });
    this.input.on("submit", (e, cx) => {
      if (e.secondary) this.start(cx);
    });
    this.input.focus();
    cx.timer.after(300, () => this.input.focus());
    this.handle = cx.focus_handle();
  }

  start() {
    const p = props() ?? {};
    if (this.started) return;
    this.started = true;
    if (p.item) requestSpaces([p.item], this.input.value());
    closeOverlay(p.overlay);
  }

  render() {
    const t = theme();
    const p = props() ?? {};
    const item = p.item ?? {};
    const button = (id, label, primary, onClick) =>
      div()
        .id(id)
        .px(12)
        .h(26)
        .flex()
        .items_center()
        .rounded(6)
        .cursor_pointer()
        .font_medium()
        .when(primary, (el) => el.bg(t.accent).text_color(t.chrome).hover((s) => s.opacity(0.85)))
        .when(!primary, (el) => el.border_1().border_color(t.border).text_color(t.muted).hover((s) => s.bg(t.hover)))
        .on_click(() => onClick())
        .child(label);
    return v_flex()
      .id("task-start")
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape") closeOverlay(p.overlay);
        else if (e.key === "enter" && (e.modifiers?.platform || e.modifiers?.control)) this.start();
        else return;
        cx.stop_propagation();
      })
      .size_full()
      .p(16)
      .gap(10)
      .bg(t.popover)
      .text_size(TEXT.body)
      .child(div().font_semibold().text_color(t.foreground).child("Start with instructions"))
      .child(
        div()
          .truncate()
          .text_size(TEXT.caption)
          .text_color(t.dim)
          .child(`${item.repository?.split("/").pop() ?? ""}#${item.number ?? ""} ${item.title ?? ""}`),
      )
      .child(
        Textarea.new(this.input)
          .w_full()
          .flex_1()
          .px(10)
          .py(8)
          .rounded(6)
          .border_1()
          .border_color(t.accent)
          .bg(t.background)
          .text_color(t.foreground),
      )
      .child(
        h_flex()
          .gap(8)
          .items_center()
          .child(div().flex_1().text_size(TEXT.caption).text_color(t.dim).child("Added under the prompt · cmd-enter starts"))
          .child(button("task-start-cancel", "Cancel", false, () => closeOverlay(p.overlay)))
          .child(button("task-start-go", "Start", true, () => this.start())),
      );
  }
}
