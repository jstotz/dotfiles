// A local Markdown artifact, rendered in a tab: the sidebar's Artifacts tab and pins
// open it (my-sidebar/views/artifacts.js) with props {file}. It reloads when the file
// changes, and while it's on screen marks the version drawn as seen, which clears the
// pin's dot. A herdr://space/<id> link goes to that space (links.js). SEEN and OPEN are the sidebar's.
import { div } from "gpui-kit";
import { v_flex, TextView } from "gpui-base";
import { checking, exec, focused, notify, run, setShared, shared, spaces, theme, watchFolder, window } from "herdr";
import * as fs from "fs/promises";
import { findSpace, spaceRef } from "./links.js";

const SEEN = "my-artifacts.seen"; // file -> the modified time seen, in ms
const OPEN = "my-artifacts.open"; // file -> the tab showing it

const dirname = (p) => p.replace(/\/[^/]*$/, "") || "/";

export class Document {
  constructor(file, cx) {
    this.file = file;
    this.text = null;
    this.modified = 0;
    if (checking()) return;
    // The icon the sidebar gives this mod's tabs (my-sidebar/views/agents.js, tabRow).
    const icons = shared("mod-icons") ?? {}, icon = "mods/my-artifacts/artifact.svg";
    if (icons["my-artifacts"] !== icon) setShared("mod-icons", { ...icons, "my-artifacts": icon });
    cx.spawn(async (cx) => {
      while (!this.closed) {
        await this.load();
        cx.notify();
        try {
          let changed;
          do changed = await watchFolder(dirname(file));
          while (!this.closed && changed.length && !changed.some((p) => p === file || p === dirname(file)));
        } catch {
          await cx.sleep(10000);
        }
        await cx.sleep(200);
      }
    });
    cx.timer.every(1000, () => this.markSeen());
  }

  // The time first: a write in between leaves the dot on, never off.
  async load() {
    try {
      const at = await exec("stat", ["-f", "%Fm", this.file]);
      if (at.code !== 0) throw new Error("gone");
      this.text = await fs.readFile(this.file, "utf8");
      this.modified = Number(at.stdout) * 1000;
      this.error = null;
    } catch {
      this.error = "The file is gone.";
    }
  }

  markSeen() {
    if (!this.modified || this.error || window()?.visible === false) return;
    if (focused()?.tab !== (shared(OPEN) ?? {})[this.file]) return;
    const seen = shared(SEEN) ?? {};
    if (this.modified > (seen[this.file] ?? 0)) setShared(SEEN, { ...seen, [this.file]: this.modified });
  }

  follow(url, cx) {
    const ref = spaceRef(url);
    if (ref === null) return cx.open_url(url);
    const space = findSpace(ref, spaces());
    if (space) run("space.select", { id: space.id });
    else notify({ title: "That space isn't open any more" });
  }

  close() {
    this.closed = true;
  }

  render() {
    const t = theme();
    return v_flex()
      .id("my-artifacts-document")
      .size_full()
      .bg(t.background)
      .text_size(13)
      .text_color(t.foreground)
      .child(
        this.error
          ? div().m_auto().text_color(t.dim).child(this.error)
          : TextView.markdown("my-artifacts-markdown", this.text ?? "").selectable(true).on_link_click((url, cx) => this.follow(url, cx)).scrollable(true).flex_1().min_h(0).px(24).py(16),
      );
  }
}
