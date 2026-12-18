// The window's bottom bar: Herdr's workspace-status mod (as shipped with 0.1.16:
// machine, branch, agents, the palette hint), with the selected space's pull request
// after the agents, as its sidebar lines show them (pr-mark.js).
// Compare with mods/workspace-status after a Herdr upgrade.
//
// The PR comes from the spaces list's cache in shared state (gh.prs, git/pr-status.js);
// this bar only reads it.
import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { spaces, agents, theme, run, window, keys, shared } from "herdr";
import { spacePRs, spaceStack } from "../shared.js";
import { PRMark, PRHover } from "./pr-mark.js";
import { GH } from "../git/github.js";

function formatShortcut(keys, mac) {
  const labels = mac
    ? { control: "⌃", alt: "⌥", shift: "⇧", platform: "⌘", function: "Fn" }
    : { control: "Ctrl", alt: "Alt", shift: "⇧", platform: "Super", function: "Fn" };
  const modifier = new Map([
    ["ctrl", "control"],
    ["alt", "alt"],
    ["shift", "shift"],
    ["fn", "function"],
    ["cmd", "platform"],
    ["super", "platform"],
    ["win", "platform"],
    ["secondary", mac ? "platform" : "control"],
  ]);
  const keyLabels = new Map([...Object.entries(labels), ["escape", "Esc"], ["pageup", "Page Up"], ["pagedown", "Page Down"]]);
  const lowerAscii = (text) => text.replace(/[A-Z]/g, (letter) => letter.toLowerCase());

  return (keys ?? "")
    .split(/\p{White_Space}+/u)
    .filter(Boolean)
    .map((stroke) => {
      const parts = stroke.split("-");
      const held = new Set();
      let key;
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i];
        const lower = lowerAscii(part);
        const mod = modifier.get(lower);
        if (mod) {
          held.add(mod);
        } else if (i === parts.length - 1) {
          if (/^[A-Z]$/.test(part)) held.add("shift");
          key = lower;
        } else if (parts[i + 1] === "" && stroke.endsWith("-")) {
          key = "-";
          break;
        } else if (parts[i + 1].length > 1 && parts[i + 1].startsWith(">")) {
          key = part;
          i++;
        } else {
          return stroke;
        }
      }
      // A modifier-only stroke presses the first held key in GPUI's priority order.
      if (key === undefined) {
        key = ["shift", "control", "alt", "platform", "function"].find((mod) => held.has(mod));
        if (key === undefined) return stroke;
        held.delete(key);
      }
      const first = [...key][0] ?? "";
      const label = keyLabels.get(key) ?? first.toUpperCase() + key.slice(first.length);
      return [...Object.keys(labels).filter((mod) => held.has(mod)).map((mod) => labels[mod]), label].join(mac ? "" : " ");
    })
    .join(", ");
}

export class Status {
  init() {}

  // The palette key as actually bound, not a hardcoded one; without a
  // binding the hint stays useful ("commands") instead of lying.
  hint() {
    const b = keys().find((k) => k.section === "global" && k.action === "app.palette");
    const key = formatShortcut(b?.keys, window()?.platform === "macos");
    return key ? `${key}  commands` : "commands";
  }

  // The space's PRs, drawn as its sidebar lines draw them (views/pr-mark.js) but without
  // titles: on a gh stack every layer bottom first, the checked-out one on a pill (the
  // triangle the sidebar's vertical list uses points sideways in a row) and merged layers faded, else the checkout's own PRs. Its colour says whose move it is;
  // a click opens a PR, and its tooltip says the rest.
  pullRequests(space, t) {
    const me = shared(GH.viewer) ?? null;
    const layers = spaceStack(space).filter((l) => l.pr || l.merged);
    const stacked = layers.length > 1;
    const rows = stacked
      ? layers.map((l) => ({ ...l, pr: l.pr ?? { state: "MERGED", number: l.number, repository: l.repository } }))
      : spacePRs(space).map((pr, i) => ({ pr, number: pr.number, current: i === 0, merged: pr.state === "MERGED" }));
    if (!rows.length) return null;
    return h_flex()
      .gap(12)
      .items_center()
      .children(
        rows.map((r) => {
          const url = r.pr.url || `https://github.com/${r.pr.repository}/pull/${r.number}`;
          const chip = h_flex()
            .id(`status-pr-${r.number}`)
            .gap(2)
            .items_center()
            .rounded(5)
            .px(5)
            .mx(-5)
            .py(1)
            .cursor_pointer()
            .when(stacked && r.current, (el) => el.bg(t.selected))
            .hover((s) => s.bg(t.hover))
            .on_click((_e, cx) => cx.open_url(url))
            .child(PRMark(r.pr, t, { faded: r.merged && !r.current, viewer: me }));
          // A layer GitHub hasn't answered for yet has only its number: a plain label.
          if (!r.pr.title) return chip.tooltip(`#${r.number} · Merged`);
          const extra = [stacked && r.current ? "Checked out" : ""];
          return PRHover(`status-pr-card-${r.number}`, chip, r.pr, t, { viewer: me, extra, anchor: "bottom_left" });
        }),
      );
  }

  render() {
    const t = theme();
    const space = spaces().find((s) => s.active);
    const list = agents();
    const needs = list.filter((a) => a.status === "blocked").length;
    const label = (icon, text) =>
      h_flex().gap(6).items_center().child(svg(`mods/workspace-chrome/${icon}.svg`).size(13)).child(text);
    const pr = space ? this.pullRequests(space, t) : null;
    return h_flex()
      .size_full()
      .px(14)
      .gap(16)
      .items_center()
      .bg(t.chrome)
      .border_t(1)
      .border_color(t.border)
      .text_size(11.8)
      .text_color(t.muted)
      .child(label(space?.machine ? "server" : "monitor", space?.machine ?? "This computer"))
      .when(Boolean(space?.branch), (el) => el.child(label("branch", space.branch)))
      .child(
        h_flex()
          .gap(6)
          .items_center()
          .child(div().size(6).rounded(3).bg(t.dim))
          .child(`${list.length} ${list.length === 1 ? "agent" : "agents"}`)
          .when(needs > 0, (el) => el.child(div().text_color(t.blocked).child(`· ${needs} ${needs === 1 ? "needs" : "need"} you`))),
      )
      .when(Boolean(pr), (el) => el.child(pr))
      .child(div().flex_1())
      .child(div().id("palette").text_color(t.dim).on_click(() => run("app.palette")).child(this.hint()));
  }
}
