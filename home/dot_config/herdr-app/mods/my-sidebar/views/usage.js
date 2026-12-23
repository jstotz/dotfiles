// The line above the sidebar's footer: each agent subscription in use, as its icon and
// the percent used of its fullest limit (yellow from 75%, red from 90%). A click, or
// `my-sidebar.usage`, opens a card with every limit, whether it lasts until its reset,
// and token totals. Only providers with a live agent or a session in the last 30 days show.
//
// Data comes from the CodexBar CLI (git/usage.js). When it can't use claude.ai it starts a
// `claude` instead, which takes about 30s, so reads are spaced out, stop while the window is hidden, and the last
// ones are kept in localStorage across reloads.
import { div, image } from "gpui-kit";
import { h_flex, v_flex, Popover } from "gpui-base";
import { agents, checking, exec, home, nextCommand, theme, window } from "herdr";
import { PROVIDERS, count, expired, headline, keepResets, level, pace, paceText, readCost, readUsage, span } from "../git/usage.js";
import { IconButton, SIZE, TEXT } from "./ui.js";

const STORE = "usage.readings";
const EVERY = 5 * 60000;
const COST_EVERY = 30 * 60000;
// Past this a reading is dimmed: polling has been failing.
const STALE = 30 * 60000;
const WIDTH = 300;
const BAR = WIDTH - 26;

export class Usage {
  init(_props, cx) {
    this.readings = {};
    this.sessions = new Set();
    this.busy = new Set();
    this.open = null;
    this.focus = cx.focus_handle();
    try {
      this.readings = JSON.parse(localStorage.getItem(STORE) ?? "{}") ?? {};
    } catch {}
    if (checking()) return;
    cx.spawn(async (cx) => {
      await this.findSessions();
      cx.notify();
      this.poll(cx);
    });
    cx.timer.every(60000, (cx) => {
      if (window()?.visible === false) return;
      this.poll(cx);
      cx.notify();
    });
    cx.timer.every(3600000, (cx) => cx.spawn(() => this.findSessions()));
    cx.spawn(async (cx) => {
      for (;;) {
        // "usage" is the first provider's card, "usage:codex" a given one's.
        const [name, id] = (await nextCommand()).split(":");
        if (name !== "usage") continue;
        const p = this.shown().find((x) => !id || x.id === id);
        this.toggle(this.open ? null : (p?.id ?? null), cx);
      }
    });
  }

  // Providers with a session file written in the last 30 days.
  async findSessions() {
    for (const p of PROVIDERS) {
      const dirs = p.sessions.map((d) => `${home()}/${d}`);
      const r = await exec("find", [...dirs, "-name", p.names, "-mtime", "-30", "-print", "-quit"]).catch(() => null);
      if (r?.stdout.trim()) this.sessions.add(p.id);
      else this.sessions.delete(p.id);
    }
  }

  shown() {
    const live = agents();
    return PROVIDERS.filter(
      (p) => this.sessions.has(p.id) || live.some((a) => p.agent.test(a.program?.key ?? "") || p.agent.test(a.app ?? "")),
    );
  }

  poll(cx) {
    const now = Date.now();
    for (const p of this.shown()) {
      const r = this.readings[p.id];
      const tried = r?.triedAt ?? 0;
      // A window that reset since the last read is worth asking about sooner.
      const reset = r?.windows?.some((w) => expired(w, now) && w.resetsAt > tried);
      if (reset || now - tried >= EVERY) this.read(p, cx);
    }
  }

  // Keeps the last good reading when a new one fails, with the reason.
  read(p, cx) {
    if (this.busy.has(p.id)) return;
    this.busy.add(p.id);
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = await exec("codexbar", ["usage", "--provider", p.id, "--json"], { timeout: 90000 });
        const { plan, windows } = readUsage(p, r.stdout);
        const now = Date.now();
        this.save(p.id, { plan, windows: keepResets(windows, this.readings[p.id]?.windows, now), at: now, error: null });
      } catch (e) {
        this.save(p.id, { error: String(e?.message ?? e) });
      }
      this.busy.delete(p.id);
      cx.notify();
    });
  }

  // Token totals scan every session file, so they are read only for an open card.
  readCost(p, cx) {
    const key = `${p.id}.cost`;
    if (this.busy.has(key) || Date.now() - (this.readings[p.id]?.costAt ?? 0) < COST_EVERY) return;
    this.busy.add(key);
    cx.spawn(async (cx) => {
      const r = await exec("codexbar", ["cost", "--provider", p.id, "--json"], { timeout: 90000 }).catch(() => null);
      const cost = r && readCost(p, r.stdout);
      if (cost) this.save(p.id, { cost, costAt: Date.now() });
      this.busy.delete(key);
      cx.notify();
    });
  }

  save(id, fields) {
    const triedAt = "error" in fields ? Date.now() : this.readings[id]?.triedAt;
    this.readings[id] = { ...this.readings[id], ...fields, triedAt };
    localStorage.setItem(STORE, JSON.stringify(this.readings));
  }

  toggle(id, cx) {
    this.open = id;
    const p = PROVIDERS.find((x) => x.id === id);
    if (p) {
      this.focus.focus();
      this.readCost(p, cx);
    }
    cx.notify();
  }

  color(used, t) {
    return { critical: t.ansi1, warn: t.ansi3, ok: t.muted }[level(used)];
  }

  chip(p, t) {
    const now = Date.now();
    const r = this.readings[p.id];
    const used = r?.windows ? headline(r.windows, now) : null;
    const text = used !== null ? `${Math.round(used)}%` : this.busy.has(p.id) ? "…" : r?.error && !r.windows ? "!" : "–";
    const trigger = h_flex()
      .id(`usage-${p.id}`)
      .h(SIZE.icon - 4)
      .px(6)
      .gap(5)
      .flex_none()
      .items_center()
      .rounded(6)
      .cursor_pointer()
      .text_size(TEXT.small)
      .text_color(used === null ? t.dim : this.color(used, t))
      .when(this.open === p.id, (el) => el.bg(t.selected))
      .when(Boolean(r?.at) && now - r.at > STALE, (el) => el.opacity(0.55))
      .hover((s) => s.bg(t.hover))
      .accessibility_label(`${p.name} usage: ${text}`)
      .child(image(`icons/${p.id}.svg`).size(13).flex_none())
      .child(text);
    return Popover.new(`usage-card-${p.id}`)
      .open(this.open === p.id)
      .anchor("bottom_left")
      .track_focus(this.focus)
      .on_open_change((open, cx) => {
        // Pressing another chip closes this card after that one opened.
        if (open || this.open === p.id) this.toggle(open ? p.id : null, cx);
      })
      .trigger(trigger)
      .when(this.open === p.id, (el) => el.content(this.card(p, r, now, t)));
  }

  limit(w, i, now, t) {
    if (w.used === null)
      return v_flex()
        .id(`limit-${i}`)
        .gap(4)
        .child(div().font_medium().text_color(t.foreground).child(w.title))
        .child(div().text_size(TEXT.caption).text_color(t.dim).child("Not reported"));
    const gone = expired(w, now);
    const p = pace(w, now);
    const tint = level(w.used) === "ok" ? t.accent : this.color(w.used, t);
    const words = gone ? "Reset since the last reading" : paceText(w, now);
    const bad = !gone && (w.used >= 100 || Boolean(p?.runsOutAt));
    return v_flex()
      .id(`limit-${i}`)
      .gap(4)
      .child(
        h_flex()
          .justify_between()
          .child(div().font_medium().text_color(t.foreground).child(w.title))
          .child(div().text_color(gone ? t.dim : t.foreground).child(gone ? "–" : `${Math.round(100 - w.used)}% left`)),
      )
      .child(
        // The tick is how much of the window's time has passed.
        div()
          .relative()
          .w(BAR)
          .h(6)
          .rounded(3)
          .bg(t.raised)
          .when(!gone && w.used > 0, (el) => el.child(div().h(6).w(Math.max(3, (BAR * w.used) / 100)).rounded(3).bg(tint)))
          .when(Boolean(p), (el) =>
            el.child(div().absolute().top(-2).left(Math.min(BAR - 2, (BAR * (p?.elapsed ?? 0)) / 100)).w(2).h(10).bg(t.foreground)),
          ),
      )
      .child(
        h_flex()
          .justify_between()
          .text_size(TEXT.caption)
          .text_color(t.muted)
          .child(`${Math.round(w.used)}% used`)
          .child(w.resetsAt && !gone ? `Resets in ${span(w.resetsAt - now)}` : ""),
      )
      .when(Boolean(words), (el) =>
        el.child(div().text_size(TEXT.caption).text_color(bad ? t.ansi1 : t.dim).whitespace_normal().child(words)),
      );
  }

  stat(label, value, t) {
    return h_flex()
      .justify_between()
      .child(div().text_color(t.muted).child(label))
      .child(div().text_color(t.foreground).child(value));
  }

  stats(p, r, t) {
    const total = (x) => `${count(x.tokens)} tokens${x.cost === null ? "" : ` · $${x.cost.toFixed(x.cost < 100 ? 2 : 0)}`}`;
    const box = v_flex().pt(9).gap(4).border_t(1).border_color(t.border).text_size(TEXT.caption);
    if (!r?.cost)
      return box.child(div().text_color(t.dim).child(this.busy.has(`${p.id}.cost`) ? "Counting tokens…" : "No token totals"));
    return box
      .child(this.stat("Today", total(r.cost.today), t))
      .child(this.stat("Last 30 days", total(r.cost.month), t))
      .when(Boolean(r.cost.topModel), (el) => el.child(this.stat("Most used model", r.cost.topModel ?? "", t)))
      .child(div().text_color(t.dim).child("Dollars are API list prices, not billed."));
  }

  card(p, r, now, t) {
    const busy = this.busy.has(p.id);
    return v_flex()
      .id(`usage-body-${p.id}`)
      .w(WIDTH)
      .p(12)
      .gap(11)
      .rounded(8)
      .border_1()
      .border_color(t.border)
      .bg(t.popover)
      .text_size(TEXT.small)
      .text_color(t.foreground)
      .track_focus(this.focus)
      .on_key_down((e, cx) => {
        if (e.key !== "escape") return;
        cx.stop_propagation();
        this.toggle(null, cx);
      })
      .child(
        h_flex()
          .gap(7)
          .items_center()
          .child(image(`icons/${p.id}.svg`).size(15).flex_none())
          .child(div().text_size(TEXT.body).font_semibold().child(p.name))
          .when(Boolean(r?.plan), (el) => el.child(div().text_color(t.muted).child(r?.plan ?? "")))
          .child(div().flex_1())
          .child(
            div()
              .text_size(TEXT.caption)
              .text_color(t.dim)
              .child(busy ? "Updating…" : r?.at ? `${span(now - r.at)} ago` : ""),
          )
          .child(IconButton({ id: "usage-refresh", icon: "refresh", label: "Refresh", iconSize: 13, muted: true, onClick: (cx) => this.read(p, cx) })),
      )
      .children((r?.windows ?? []).map((w, i) => this.limit(w, i, now, t)))
      .when(Boolean(r?.error), (el) =>
        el.child(div().text_size(TEXT.caption).text_color(t.ansi3).whitespace_normal().child(`Last read failed: ${r?.error}`)),
      )
      .when(!r?.windows && !r?.error, (el) => el.child(div().text_color(t.muted).child("Reading limits…")))
      .child(this.stats(p, r, t));
  }

  render() {
    const t = theme();
    return h_flex()
      .id("sidebar-usage")
      .size_full()
      .px(8)
      .gap(4)
      .items_center()
      .bg(t.chrome)
      .border_t(1)
      .border_color(t.border)
      .children(this.shown().map((p) => this.chip(p, t)));
  }
}
