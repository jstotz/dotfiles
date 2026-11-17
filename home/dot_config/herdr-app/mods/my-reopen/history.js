// Closed panes and tabs to browse and restore, newest close first: a list on the
// left, and on the right a preview of the selected close: for a Claude session,
// the title Claude Code gave it, the last prompt and its last reply
// (transcripts.mjs), then each pane's last screen as herdr-core kept it.
// Click or arrow keys select, double-click or Enter restores, Esc closes.
// Opened as a dialog by the sidebar footer's clock (my-sidebar views/footer.js).

import { div, svg } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle, TextView } from "gpui-base";
import { props, closeOverlay, notify, theme, settings, home, checking } from "herdr";
import { closedTerminals, closes, names, restore, lastScreen, summaries, agentOf } from "./lib.js";

const Icon = (name, size = 14) => svg(`mods/my-reopen/icons/${name}.svg`).size(size).flex_none();
// The bottom of a screen holds what was happening last; more is noise in a preview.
const SCREEN_ROWS = 40;

function ago(ms) {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

const tilde = (path) => {
  const h = home();
  return path && h && path.startsWith(h) ? `~${path.slice(h.length)}` : (path ?? "");
};

export class History {
  init(_props, cx) {
    this.groups = null;
    this.error = null;
    this.sel = 0;
    this.screens = {}; // address → last screen text (null while reading)
    this.summaries = {}; // Claude session → { title, prompt, reply }
    this.restoring = false;
    this.handle = cx.focus_handle();
    this.handle.focus();
    cx.timer.after(300, () => this.handle.focus());
    this.list = ScrollHandle.new();
    this.preview = ScrollHandle.new();
    if (checking()) return;
    cx.spawn(async (cx) => {
      try {
        const closed = await closedTerminals();
        this.groups = closes(closed);
        cx.notify();
        this.readScreens(cx);
        this.summaries = await summaries(closed);
      } catch (e) {
        this.error = String(e?.message ?? e);
        this.groups ??= [];
      }
      cx.notify();
    });
  }

  selected() {
    return this.groups?.[this.sel] ?? null;
  }

  /** The selected close's screens, each read once. */
  readScreens(cx) {
    const g = this.selected();
    if (!g) return;
    for (const t of g.terminals) {
      if (t.address in this.screens) continue;
      this.screens[t.address] = null;
      cx.spawn(async (cx) => {
        this.screens[t.address] = await lastScreen(t.address).catch(() => "");
        cx.notify();
      });
    }
  }

  select(i, cx) {
    if (!this.groups?.length) return;
    this.sel = Math.max(0, Math.min(this.groups.length - 1, i));
    this.list.scroll_to_item(this.sel);
    this.preview.scroll_to_item(0);
    this.readScreens(cx);
    cx.notify();
  }

  restore(cx) {
    const g = this.selected();
    if (!g || this.restoring) return;
    this.restoring = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        await restore(g, this.groups.length - 1, cx);
      } catch (e) {
        notify({ title: "Couldn't reopen", body: String(e?.message ?? e), level: "error" });
      }
      closeOverlay(props()?.overlay);
    });
  }

  /** The Claude summary of a close: its agent pane's, if it had one. */
  summaryOf(g) {
    for (const t of g.terminals) {
      const s = agentOf(t) && this.summaries[t.labels["revive.session"]];
      if (s) return s;
    }
    return null;
  }

  title(g) {
    const { space, tab } = names(g.lead);
    return this.summaryOf(g)?.title || (tab && !/^\d+$/.test(tab) ? tab : "") || tilde(g.lead.cwd) || space || "Pane";
  }

  row(g, i, t) {
    const on = i === this.sel;
    const { space, tab } = names(g.lead);
    const agent = g.terminals.some(agentOf);
    const title = this.title(g);
    const where = [space, tab && tab !== title ? tab : null].filter(Boolean).join(" / ");
    const meta = [where, ago(g.lead.finished_ms), g.terminals.length > 1 ? `${g.terminals.length} panes` : null]
      .filter(Boolean)
      .join(" · ");
    return h_flex()
      .id(`closed-${g.id}`)
      .px(8)
      .py(6)
      .gap(9)
      .items_start()
      .rounded(7)
      .cursor_pointer()
      .when(on, (el) => el.bg(t.selected))
      .when(!on, (el) => el.hover((s) => s.bg(t.hover)))
      .on_click((e, cx) => {
        if (e.click_count >= 2) this.restore(cx);
        else this.select(i, cx);
      })
      .child(div().mt(2).text_color(agent ? t.accent : t.muted).child(Icon(agent ? "bot" : "terminal", 14)))
      .child(
        v_flex()
          .flex_1()
          .min_w(0)
          .gap(1)
          .child(div().truncate().text_color(t.foreground).child(title))
          .child(div().truncate().text_size(11.5).text_color(t.muted).child(meta)),
      );
  }

  section(label, body, t) {
    return v_flex()
      .gap(4)
      .child(div().text_size(11).font_semibold().text_color(t.dim).child(label.toUpperCase()))
      .child(body);
  }

  screen(term, t, labelled) {
    const text = this.screens[term.address];
    const lines = (text ?? "").split("\n").slice(-SCREEN_ROWS);
    const { tab } = names(term);
    const label = labelled ? `Screen · ${agentOf(term) ?? "shell"} · ${tilde(term.cwd)}` : "Last screen";
    const body = v_flex()
      .p(10)
      .rounded(6)
      .bg(t.background)
      .border(1)
      .border_color(t.border)
      .overflow_hidden()
      .font_family(settings().font_family)
      .text_size(11)
      .text_color(t.foreground)
      .when(text === null, (el) => el.text_color(t.muted).child("Reading…"))
      .when(text === "", (el) => el.text_color(t.muted).child(`No screen was kept${tab ? ` for ${tab}` : ""}.`))
      .when(Boolean(text), (el) => el.children(lines.map((l) => div().whitespace_nowrap().child(l || " "))));
    return this.section(label, body, t);
  }

  previewOf(g, t) {
    const { space, tab } = names(g.lead);
    const s = this.summaryOf(g);
    const closedAt = new Date(g.lead.finished_ms).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" });
    const multi = g.terminals.length > 1;
    return v_flex()
      .id("closed-preview")
      .flex_1()
      .h_full()
      .min_w(0)
      .min_h(0)
      .p(16)
      .gap(14)
      .overflow_y_scrollbar()
      .track_scroll(this.preview)
      .child(
        v_flex()
          .gap(3)
          .child(div().text_size(15).font_semibold().text_color(t.foreground).child(this.title(g)))
          .child(
            div()
              .text_size(12)
              .text_color(t.muted)
              .child([[space, tab].filter(Boolean).join(" / "), `closed ${closedAt}`].filter(Boolean).join(" · ")),
          )
          .child(div().text_size(12).text_color(t.dim).truncate().child(tilde(g.lead.labels["revive.cwd"] || g.lead.cwd))),
      )
      .when(Boolean(s?.prompt), (el) =>
        el.child(this.section("Last prompt", div().text_color(t.foreground).child(s.prompt), t)),
      )
      .when(Boolean(s?.reply), (el) =>
        el.child(
          this.section(
            "Last reply",
            TextView.markdown(`closed-reply-${g.id}`, s.reply).text_size(13).w_full().min_w(0).scrollable(false).selectable(true),
            t,
          ),
        ),
      )
      .children(g.terminals.map((term) => this.screen(term, t, multi)));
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
      .when(primary, (el) => el.bg(t.solid).text_color(t.solid_foreground).when(enabled, (e) => e.hover((s) => s.opacity(0.9))))
      .when(!primary, (el) => el.border(1).border_color(t.border).text_color(t.foreground).hover((s) => s.bg(t.hover)))
      .child(label);
  }

  render() {
    const t = theme();
    const p = props() ?? {};
    const groups = this.groups;
    const g = this.selected();
    const empty = groups === null ? "Reading herdr-core…" : this.error ? this.error : "No closed panes are left in herdr-core.";
    return v_flex()
      .id("closed-history")
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape") closeOverlay(p.overlay);
        else if (e.key === "enter") this.restore(cx);
        else if (e.key === "up" || e.key === "k") this.select(this.sel - 1, cx);
        else if (e.key === "down" || e.key === "j") this.select(this.sel + 1, cx);
        else return;
        cx.stop_propagation();
      })
      .size_full()
      .bg(t.popover)
      .text_size(13)
      .child(
        h_flex()
          .px(16)
          .h(44)
          .flex_none()
          .gap(8)
          .items_center()
          .border_b(1)
          .border_color(t.border)
          .child(div().text_color(t.muted).child(Icon("history", 15)))
          .child(div().font_semibold().text_color(t.foreground).child("Closed panes"))
          .child(div().text_size(12).text_color(t.dim).child(groups?.length ? String(groups.length) : "")),
      )
      .child(
        h_flex()
          .flex_1()
          .min_h(0)
          .overflow_hidden()
          .items_stretch()
          .child(
            v_flex()
              .id("closed-list")
              .w(320)
              .h_full()
              .flex_none()
              .p(6)
              .gap(1)
              .border_r(1)
              .border_color(t.border)
              .overflow_y_scrollbar()
              .track_scroll(this.list)
              .when(!groups?.length, (el) => el.child(div().p(10).text_color(t.muted).child(empty)))
              .children((groups ?? []).map((g, i) => this.row(g, i, t))),
          )
          .when(Boolean(g), (el) => el.child(this.previewOf(g, t)))
          .when(!g, (el) => el.child(div().flex_1())),
      )
      .child(
        h_flex()
          .px(16)
          .h(48)
          .flex_none()
          .gap(8)
          .items_center()
          .border_t(1)
          .border_color(t.border)
          .child(div().flex_1().text_size(12).text_color(t.dim).child("↑↓ browse · ↵ or double-click restores · ⌘⇧T reopens the last"))
          .child(this.button("closed-cancel", "Close", false, true, () => closeOverlay(p.overlay), t))
          .child(
            this.button("closed-restore", this.restoring ? "Restoring…" : "Restore", true, Boolean(g) && !this.restoring, (_e, cx) => this.restore(cx), t),
          ),
      );
  }
}
