// The Artifacts tab: the claude.ai artifacts of every Claude Code session on this
// computer, found as the right panel's are (`herdr-artifacts --all`), with the files
// in ~/.local/share/herdr-artifacts (`--files`), searchable. And its pins, drawn
// above the spaces in the Spaces tab; drag to reorder.
//
// A click opens a Markdown file in a tab here (mods/my-artifacts, props {file}), any
// other file with the system's `open`, and a claude.ai link in the browser. A pinned
// file that changed since I last saw it gets a dot. Shared with mods/my-artifacts:
// SEEN, file -> the modified time I saw, and OPEN, file -> the tab showing it.
import { div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { checking, exec, home, panes, run, setShared, shared, spaces, theme, watchFolder, window } from "herdr";
import { ago, isMarkdown, isUnseen, movePin, pinnedRows, search, toRows } from "../git/artifact-list.js";
import { TEXT, SIZE, Icon, IconButton } from "./ui.js";

const PINS = "my-artifacts.pins"; // [{id, title, local}], in order
const SEEN = "my-artifacts.seen";
const OPEN = "my-artifacts.open";
const CLAUDE_EVERY = 60000;
// Every row is redrawn with the window: past this, search.
const SHOWN = 100;

const cli = () => `${home()}/.local/bin/herdr-artifacts`;
const folder = () => `${home()}/.local/share/herdr-artifacts`;

async function read(what) {
  const r = await exec(cli(), ["--json", what], { timeout: 120000 });
  if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim() || `exit ${r.code}`);
  return JSON.parse(r.stdout);
}

export class Artifacts {
  init(_props, cx) {
    this.claude = null;
    this.files = null;
    this.error = null;
    this.busy = false;
    this.readAt = 0;
    this.text = "";
    this.hovered = null;
    this.pressed = null;
    this.over = null;
    this.input = InputState.new({ placeholder: "Search artifacts…" });
    this.input.on("change", (_e, cx) => {
      this.text = this.input.value();
      cx.notify();
    });
    if (checking()) return;
    // Local files as they change; a file replaced in two steps settles first.
    cx.spawn(async (cx) => {
      for (;;) {
        try {
          this.files = await read("--files"); // makes the folder too
          this.fileError = null;
        } catch (e) {
          this.fileError = String(e.message ?? e);
        }
        cx.notify();
        try {
          await watchFolder(folder());
        } catch {
          await cx.sleep(30000);
        }
        await cx.sleep(200);
      }
    });
  }

  // While the tab shows: the sessions again when the last read is a minute old.
  tick(cx) {
    if (window()?.visible !== false && Date.now() - this.readAt > CLAUDE_EVERY) this.refresh(cx);
  }

  refresh(cx) {
    if (this.busy) return;
    this.busy = true;
    this.readAt = Date.now();
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        this.claude = await read("--all");
        this.error = null;
      } catch (e) {
        this.error = String(e.message ?? e);
      }
      this.busy = false;
      cx.notify();
    });
  }

  refreshButton(t) {
    if (this.busy)
      return h_flex()
        .size(SIZE.icon)
        .flex_none()
        .items_center()
        .justify_center()
        .child(Icon("spinner", 13).text_color(t.working).spin(900));
    return IconButton({
      id: "artifacts-refresh",
      icon: "refresh",
      label: "Read the sessions now",
      iconSize: 13,
      muted: true,
      onClick: (cx) => this.refresh(cx),
    });
  }

  pins() {
    const pins = shared(PINS);
    return Array.isArray(pins) ? pins : [];
  }

  pinned() {
    return pinnedRows(this.pins(), toRows(this.claude, this.files));
  }

  // Whether a pinned file waits to be read: the tab's dot.
  hasUnseen() {
    const seen = shared(SEEN) ?? {};
    return this.pinned().some((r) => isUnseen(r, seen));
  }

  togglePin(r, cx) {
    const pins = this.pins();
    const on = pins.some((p) => p.id === r.id);
    setShared(PINS, on ? pins.filter((p) => p.id !== r.id) : [...pins, { id: r.id, title: r.title, kind: r.kind, local: Boolean(r.local) }]);
    // From here on a change counts, not what the file already held.
    if (!on && r.local && (shared(SEEN) ?? {})[r.id] === undefined) this.markSeen(r);
    this.hovered = null;
    cx.notify();
  }

  markSeen(r) {
    setShared(SEEN, { ...(shared(SEEN) ?? {}), [r.id]: r.at });
  }

  open(r, cx) {
    if (!r.local) return cx.open_url(r.id);
    if (r.missing) return;
    if (isMarkdown(r.id)) return this.openTab(r, cx);
    this.markSeen(r);
    exec("open", [r.id]).catch((e) => console.warn(`my-sidebar open ${r.id}: ${e.message ?? e}`));
  }

  // One tab per file, in the space on screen: one open in another space moves here,
  // unless it's all that space holds.
  openTab(r, cx) {
    if (this.opening) return;
    this.opening = true;
    cx.spawn(async (cx) => {
      try {
        const old = (shared(OPEN) ?? {})[r.id];
        const place = old && panes().some((p) => p.tab === old && p.mod === "my-artifacts") ? spaces().find((s) => s.tabs.some((x) => x.id === old)) : null;
        if (place?.active) return void run("tab.select", { id: old });
        const args = { name: r.title, mod: "my-artifacts", props: { file: r.id } };
        const made = await exec(`${home()}/.local/bin/herdr-app`, ["do", "tab.new", JSON.stringify(args)], { timeout: 10000 });
        const { tab, error } = JSON.parse(made.stdout || "{}");
        if (!tab) throw new Error(error ?? made.stderr ?? "no tab");
        setShared(OPEN, { ...(shared(OPEN) ?? {}), [r.id]: tab });
        if (place?.tabs.length > 1) run("tab.close", { id: old });
      } catch (e) {
        console.warn(`my-sidebar open ${r.id}: ${e.message ?? e}`);
      } finally {
        this.opening = false;
        cx.notify();
      }
    });
  }

  pinButton(r, pinned, t) {
    return div()
      .id(`artifact-pin-${r.id}`)
      .flex_none()
      .p(2)
      .rounded(4)
      .text_color(t.dim)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .tooltip(pinned ? "Unpin" : "Pin above the spaces")
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_mouse_up("left", (_e, cx) => {
        cx.stop_propagation();
        this.togglePin(r, cx);
      })
      .child(Icon(pinned ? "pin-off" : "pin", 13));
  }

  dot(t) {
    return div().size(7).flex_none().rounded(4).bg(t.accent);
  }

  // The tabs that show a pinned file and nothing else: the pin stands for them, so
  // they get no row beneath their space.
  pinTabs() {
    const open = shared(OPEN) ?? {};
    const all = panes();
    return new Set(
      this.pins()
        .map((p) => open[p.id])
        .filter((id) => {
          const inTab = id ? all.filter((p) => p.tab === id) : [];
          return inTab.length > 0 && inTab.every((p) => p.mod === "my-artifacts");
        }),
    );
  }

  // The Spaces tab's rows above the spaces: press to open, drag to reorder. Lit while
  // its file is on screen.
  pinRows(t, shownTab) {
    const rows = this.pinned();
    const open = shared(OPEN) ?? {};
    const tabs = this.pinTabs();
    const seen = shared(SEEN) ?? {};
    return rows.map((r, i) => {
      const unseen = isUnseen(r, seen);
      const gone = r.missing && r.local && this.files !== null;
      const key = `pin:${r.id}`;
      const lit = Boolean(shownTab) && open[r.id] === shownTab && tabs.has(shownTab);
      return h_flex()
        .id(`artifact-pinned-${r.id}`)
        .relative()
        .h(SIZE.row)
        .flex_none()
        .px(8)
        .gap(8)
        .items_center()
        .rounded(7)
        .cursor_pointer()
        .when(i === rows.length - 1, (el) => el.mb(6))
        .when(lit, (el) => el.bg(t.selected))
        .hover((s) => s.bg(t.hover))
        .on_hover((on, cx) => this.hover(key, on, cx))
        .tooltip(gone ? `${r.id} is gone` : unseen ? `Changed ${ago(r.at)}` : r.title)
        .on_mouse_down("left", () => {
          this.pressed = i;
          this.over = i;
        })
        .on_mouse_move((e, cx) => {
          if (this.pressed === null) return;
          // Released outside the sidebar.
          if (e.pressed_button !== "left") this.pressed = this.over = null;
          else if (this.over !== i) this.over = i;
          else return;
          cx.notify();
        })
        .on_mouse_up("left", (_e, cx) => {
          const from = this.pressed;
          this.pressed = this.over = null;
          if (from === i) this.open(r, cx);
          else if (from !== null) setShared(PINS, movePin(this.pins(), from, i));
          cx.notify();
        })
        .child(Icon(r.local ? "file" : "cloud", 14).text_color(unseen ? t.accent : t.dim))
        .child(
          div()
            .flex_1()
            .min_w(0)
            .truncate()
            .text_color(gone ? t.dim : unseen || lit ? t.foreground : t.muted)
            .when(unseen, (el) => el.font_medium())
            .child(r.title),
        )
        .when(this.hovered === key && this.pressed === null, (el) => el.child(this.pinButton(r, true, t)))
        .when(unseen, (el) => el.child(this.dot(t)))
        .when(this.pressed !== null && this.over === i && this.pressed !== i, (el) =>
          el.child(
            div()
              .absolute()
              .left(0)
              .right(0)
              .h(2)
              .bg(t.accent)
              .when(this.pressed < i, (line) => line.bottom(0))
              .when(this.pressed > i, (line) => line.top(0)),
          ),
        );
    });
  }

  hover(key, on, cx) {
    if (on) this.hovered = key;
    else if (this.hovered === key) this.hovered = null;
    else return;
    cx.notify();
  }

  row(r, pins, seen, t) {
    const pinned = pins.has(r.id);
    const unseen = pinned && isUnseen(r, seen);
    return h_flex()
      .id(`artifact-${r.id}`)
      .flex_none()
      .mx(4)
      .px(8)
      .py(5)
      .gap(8)
      .items_center()
      .rounded(6)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .on_hover((on, cx) => this.hover(r.id, on, cx))
      .tooltip(r.id)
      .on_mouse_up("left", (_e, cx) => this.open(r, cx))
      .child(Icon(r.local ? "file" : "cloud", 13).text_color(unseen ? t.accent : t.dim))
      .child(
        v_flex()
          .flex_1()
          .min_w(0)
          .gap(1)
          .child(div().truncate().text_color(t.foreground).child(r.title))
          .child(
            div()
              .truncate()
              .text_size(TEXT.caption)
              .text_color(t.dim)
              .child([r.kind, ago(r.at), r.description].filter(Boolean).join(" · ")),
          ),
      )
      .when(unseen, (el) => el.child(this.dot(t)))
      .when(pinned || this.hovered === r.id, (el) => el.child(this.pinButton(r, pinned, t)));
  }

  render() {
    const t = theme();
    const rows = search(toRows(this.claude, this.files), this.text);
    const pins = new Set(this.pins().map((p) => p.id));
    const seen = shared(SEEN) ?? {};
    const note = (text, color = t.dim) =>
      div().px(16).py(8).text_size(TEXT.caption).text_color(color).whitespace_normal().child(text);
    const errors = [this.error, this.fileError].filter(Boolean);
    return v_flex()
      .id("artifacts-tab")
      .flex_1()
      .min_h(0)
      .on_key_down((e, cx) => {
        if (e.key !== "escape") return;
        cx.stop_propagation();
        this.input.set_value("");
        this.text = "";
        this.input.blur();
        cx.notify();
      })
      .child(
        div()
          .flex_none()
          .px(8)
          .pb(6)
          .child(
            Input.new(this.input)
              .h(28)
              .px(8)
              .items_center()
              .rounded(6)
              .border(1)
              .border_color(t.border)
              .bg(t.background)
              .text_color(t.foreground),
          ),
      )
      .child(
        v_flex()
          .id("artifacts-list")
          .flex_1()
          .min_h(0)
          .overflow_y_scrollbar()
          .pb(8)
          .children(errors.map((e) => note(`Couldn't read artifacts: ${e}`, t.blocked)))
          .children(rows.slice(0, SHOWN).map((r) => this.row(r, pins, seen, t)))
          .when(rows.length > SHOWN, (el) => el.child(note(`${rows.length - SHOWN} older ones: search to find them.`)))
          .when(!rows.length && !errors.length, (el) =>
            el.child(
              note(this.text ? "Nothing matches." : this.claude === null ? "Reading your sessions…" : "No artifacts yet."),
            ),
          ),
      );
  }
}
