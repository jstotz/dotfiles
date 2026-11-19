// Helpers shared by my Herdr mods. Herdr won't let a mod import from outside
// its own folder, not even through a symlink, so chezmoi renders this file
// into each mod that uses it as shared.js, from a one-line shared.js.tmpl:
//   {{ "{{" }} template "herdr-mod-shared.js" . {{ "}}" }}
// Add helpers here; a new mod that needs them gets its own shared.js.tmpl.
// Edit this source (home/.chezmoitemplates/herdr-mod-shared.js) and apply;
// `chezmoi re-add` can't write a deployed copy back to it. It's a template,
// so the source escapes literal double braces, as in the stub line above.
import { panes } from "herdr";

// ── Tab titles (my-tabs, my-sidebar, my-picker) ─────────────────────────────

// Drops what an agent puts before its title: a status glyph or spinner and the separator
// after it ("✦  Working", "⠋ - Thinking"), and Codex's blinking "[ ! ] " / "[ . ] " mark.
// Stops at an opening bracket or quote, so a title that starts with one ("[web] login")
// keeps it (from Herdr 0.1.16's agents mod).
export const clean = (s) =>
  (s ?? "")
    .replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "")
    .replace(/^\[ [!.] \] /, "")
    .trim();

// A pane's terminal title when it says something about the work, or "": not
// the terminal's address, the program's name, a working directory or user@host.
export function liveTitle(pane) {
  const live = clean(pane?.title);
  if (!live) return "";
  // clean() would strip a path's leading ~ or /: test the title with only its status glyph gone.
  const path = /^[~/]|^[A-Za-z]:\\/.test((pane.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling =
    live !== pane.terminal &&
    live !== pane.address &&
    live !== pane.program?.name &&
    !path &&
    !live.includes("@") &&
    live.toLowerCase() !== pane.program?.key;
  return telling ? live : "";
}

// Whether Herdr named this tab (it's unnamed, or named after its program),
// so an agent's live title may stand in for the name.
export const herdrNamed = (tab, pane) => !tab.named || tab.name === pane?.program?.name;

// The pane the tab bar speaks for: its agent, else its first.
export function tabLead(tab, all = panes()) {
  return all.find((p) => p.tab === tab.id && p.program?.agent) ?? all.find((p) => p.tab === tab.id);
}

// What the tab bar calls a tab: an agent's live title in place of a name Herdr
// gave; otherwise the name the person gave, or the program's.
export function tabLabel(tab, lead = tabLead(tab)) {
  const base = tab.named ? tab.name : (lead?.program?.name ?? "Terminal");
  const live = lead?.program?.agent && herdrNamed(tab, lead) ? liveTitle(lead) : "";
  return live || base;
}
