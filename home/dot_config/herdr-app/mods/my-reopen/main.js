// Reopen closed panes and tabs. Two parts, picked by `props().view`:
// - none (`mod.open:my-reopen`, bound to cmd-shift-t in keys.json): puts the
//   newest close back, or the one holding `props().address`, so pressing again
//   goes further back. A small window says what it is doing meanwhile.
// - "history" (the sidebar footer's clock): history.js, every close to browse,
//   preview and restore.
// What survives a close and how it comes back: lib.js.

import { View, div } from "gpui-kit";
import { props, closeOverlay, notify, theme, checking } from "herdr";
import { closedTerminals, closes, names, restore } from "./lib.js";
import { History } from "./history.js";

class Reopen {
  init(_props, cx) {
    this.message = "Reopening…";
    if (checking()) return;
    cx.spawn(async (cx) => {
      try {
        await this.reopen(cx);
      } catch (e) {
        notify({ title: "Couldn't reopen", body: String(e?.message ?? e), level: "error" });
      }
      closeOverlay(props().overlay);
    });
  }

  async reopen(cx) {
    const all = closes(await closedTerminals());
    if (!all.length) {
      notify({ title: "Nothing to reopen", body: "No closed panes are left in herdr-core.", level: "info" });
      return;
    }
    const address = props()?.address;
    const group = address ? all.find((g) => g.terminals.some((t) => t.address === address)) : all[0];
    if (!group) throw new Error("That pane is no longer in herdr-core's history.");
    const { space, tab } = names(group.lead);
    this.message = `Reopening ${tab || space || "pane"}…`;
    cx.notify();
    await restore(group, all.length - 1, cx);
  }

  render() {
    const t = theme();
    return div()
      .size_full()
      .flex()
      .items_center()
      .justify_center()
      .text_sm()
      .text_color(t.muted)
      .child(this.message);
  }
}

export default class ReopenMod extends View {
  init(given, cx) {
    this.part = props()?.view === "history" ? new History() : new Reopen();
    this.part.init(given, cx);
  }

  render(cx) {
    return this.part.render(cx);
  }
}
