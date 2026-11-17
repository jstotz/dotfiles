// Reopen the pane or tab closed last (`mod.open:my-reopen`, bound in keys.json).
//
// No bookkeeping of its own: herdr-core keeps a killed terminal as a finished
// record (argv, launch folder, labels, last screen) until `hc rm` or a core
// restart, and closing a pane or tab kills its terminals. The newest killed
// Herdr terminal is started again with its old herdr.space/herdr.tab labels:
// Herdr puts it back in that tab if it is still open, and recreates the tab
// (same id) if not. Terminals of one tab killed together come back together.
// Everything comes back as a shell in its folder; one that held an agent gets
// the old Revive record (`revive.*` labels) and `revive.mjs resume`, so Revive
// vets the folder and transcript and types its own resume command. The old record is then removed, so pressing again goes further back.
//
// Limits: only the last screen survives in the core, not scrollback; a shell's
// running command is not restored; panes return as Herdr's default splits.

import { View, div } from "gpui-kit";
import { exec, hc, run, spaces, panes, props, closeOverlay, notify, theme, appHome, checking } from "herdr";

// Killed on purpose by other mods, not by closing a pane.
const SKIP_LABELS = ["herdr-nvim.sidebar", "my-sidebar.archive"];
// Terminals of one tab.close die within this of each other.
const SAME_CLOSE_MS = 3000;
const REVIVE = () => `${appHome()}/mods/revive/revive.mjs`;

async function hcJson(args) {
  // Right after the subcommand: anything after `run`'s argv belongs to the program.
  const r = await hc([args[0], "--json", ...args.slice(1)]);
  if (r.code !== 0) throw new Error(r.stderr.trim() || `hc ${args[0]} failed`);
  return JSON.parse(r.stdout);
}

/** Killed Herdr terminals on this computer, newest first. */
async function closedTerminals() {
  const { terminals = [] } = await hcJson(["ls", "--all"]);
  const finished = terminals.filter((t) => t.state === "finished" && !String(t.address).includes("/"));
  const full = await Promise.all(finished.map((t) => hcJson(["get", t.address]).catch(() => null)));
  return full
    .filter((t) => t?.reason === "killed" && t.labels?.["herdr.space"] && t.labels?.["herdr.tab"])
    .filter((t) => !SKIP_LABELS.some((k) => k in t.labels))
    .sort((a, b) => b.finished_ms - a.finished_ms);
}

const isShell = (path) => /(^|\/)(zsh|bash|fish|sh)$/.test(path ?? "");

/** What to start in place of `t`: a login shell, in the agent's folder if it held one. */
function plan(t) {
  const shell = isShell(t.argv?.[0]) ? t.argv[0] : "/bin/zsh";
  const revive = Object.entries(t.labels).filter(([k]) => k.startsWith("revive."));
  const agent = t.labels["revive.session"] ? t.labels["revive.agent"] || "agent" : null;
  return { argv: [shell, "-l"], cwd: (agent && t.labels["revive.cwd"]) || t.cwd, agent, revive };
}

/** "Space / Tab" from Herdr's `where` label, split at the last separator. */
function names(t) {
  const where = t.labels?.where ?? "";
  const i = where.lastIndexOf(" / ");
  return i < 0 ? { space: where, tab: "" } : { space: where.slice(0, i), tab: where.slice(i + 3) };
}

export default class Reopen extends View {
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
    const closed = await closedTerminals();
    if (!closed.length) {
      notify({ title: "Nothing to reopen", body: "No closed panes are left in herdr-core.", level: "info" });
      return;
    }
    const last = closed[0];
    const spaceId = last.labels["herdr.space"];
    const tabId = last.labels["herdr.tab"];
    const batch = closed
      .filter((t) => t.labels["herdr.tab"] === tabId && last.finished_ms - t.finished_ms < SAME_CLOSE_MS)
      .sort((a, b) => a.created_ms - b.created_ms);

    const before = spaces();
    const space = before.find((s) => s.id === spaceId);
    const tabOpen = !!space?.tabs.some((t) => t.id === tabId);
    const { space: spaceName, tab: tabName } = names(last);
    this.message = `Reopening ${tabName || spaceName || "pane"}…`;
    cx.notify();

    const started = [];
    const resumes = [];
    for (const t of batch) {
      const { argv, cwd, agent, revive } = plan(t);
      const labels = [`herdr.space=${spaceId}`, `herdr.tab=${tabId}`, ...(agent ? revive.map(([k, v]) => `${k}=${v}`) : [])];
      const args = ["run", "--bg", "--keep", "--no-parent", ...labels.flatMap((l) => ["--label", l])];
      if (cwd) args.push("--cwd", cwd);
      const { address } = await hcJson([...args, "--", ...argv]);
      started.push(address);
      if (agent) resumes.push(address);
      await hc(["rm", t.address]);
    }
    // Revive refuses what it shouldn't resume (folder, transcript) and says why.
    const failures = (await Promise.all(resumes.map((a) => exec("node", [REVIVE(), "resume", a]))))
      .filter((r) => r.code !== 0)
      .map((r) => (r.stderr || r.stdout).trim());
    if (failures.length) notify({ title: "Revive didn't resume", body: failures.join("\n"), level: "warning" });

    // Herdr adds the tab when the core reports the terminals: wait for its panes.
    const sleep = (ms) => new Promise((resolve) => cx.timer.after(ms, resolve));
    for (let i = 0; i < 30 && !panes().some((p) => p.terminal === started[0]); i++) await sleep(100);

    if (!space && spaceName) run("space.rename", { id: spaceId, name: spaceName });
    if (!tabOpen && tabName && !/^\d+$/.test(tabName)) run("tab.rename", { id: tabId, name: tabName });
    run("pane.focus", { terminal: started[0] });

    const what = batch.length > 1 ? `${batch.length} panes` : resumes.length ? "agent session" : "shell";
    const left = closed.length - batch.length;
    notify({
      title: `Reopened ${what}`,
      body: `${tabName || spaceName}${left ? ` · ${left} more closed` : ""}`,
      level: "success",
      timeout: 3000,
    });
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
