// The window's bottom bar: Herdr's workspace-status mod (as shipped with 0.1.16:
// machine, branch, agents, the palette hint), with the selected space's pull request
// after the agents, as its sidebar row shows it: state, number and whose move it is.
// Compare with mods/workspace-status after a Herdr upgrade.
//
// The PR comes from the spaces list's cache in shared state (gh.prs, git/pr-status.js);
// this bar only reads it.
import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { spaces, agents, theme, run, window, keys, shared } from "herdr";
import { spacePRs } from "../shared.js";
import { prAppearance } from "../git/pr-status.js";
import { prTurns, turnLabel, turnText, yourTurn } from "../git/turn.js";
import { GH } from "../git/github.js";
import { Icon } from "./ui.js";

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

  // The space's first PR: its state's icon and color, number, state, and whose move it
  // is ("you" stands out). A click opens it; more PRs on the branch show as "+N".
  pullRequest(space, t) {
    const prs = spacePRs(space);
    const pr = prs[0];
    if (!pr) return null;
    const me = shared(GH.viewer) ?? null;
    const status = prAppearance(pr, t);
    const turns = prTurns(pr, me);
    const who = turnLabel(turns, me);
    const mine = yourTurn(turns);
    const url = pr.url || `https://github.com/${pr.repository}/pull/${pr.number}`;
    const tip = [`${pr.repository}#${pr.number} · ${status.label}`, turnText(turns, me), pr.title, url].filter(Boolean);
    return h_flex()
      .id("status-pr")
      .gap(6)
      .items_center()
      .rounded(4)
      .px(4)
      .mx(-4)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .tooltip(tip.join("\n"))
      .on_click((_e, cx) => cx.open_url(url))
      .child(Icon(status.icon, 13).flex_none().text_color(status.color))
      .child(div().text_color(t.foreground).child(`#${pr.number}`))
      .child(div().text_color(status.color).child(status.label))
      .when(Boolean(who), (el) =>
        el.child(
          div()
            .text_color(mine ? t.blocked : t.muted)
            .when(mine, (d) => d.font_bold())
            .child(`waiting on ${who}`),
        ),
      )
      .when(prs.length > 1, (el) => el.child(div().text_color(t.dim).child(`+${prs.length - 1}`)));
  }

  render() {
    const t = theme();
    const space = spaces().find((s) => s.active);
    const list = agents();
    const needs = list.filter((a) => a.status === "blocked").length;
    const label = (icon, text) =>
      h_flex().gap(6).items_center().child(svg(`mods/workspace-chrome/${icon}.svg`).size(13)).child(text);
    const pr = space ? this.pullRequest(space, t) : null;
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
