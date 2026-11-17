// Closed panes as herdr-core keeps them, grouped by the close that killed them,
// and putting one such group back. Shared by the reopen key (main.js) and the
// history dialog (history.js).
//
// No bookkeeping of its own: herdr-core keeps a killed terminal as a finished
// record (argv, launch folder, labels, last screen) until `hc rm` or a core
// restart, and closing a pane or tab kills its terminals. A record is started
// again with its old herdr.space/herdr.tab labels: Herdr puts it back in that
// tab if it is still open, and recreates the tab (same id) if not. Terminals of
// one tab killed together come back together. Everything comes back as a shell
// in its folder; one that held an agent gets the old Revive record (`revive.*`
// labels) and `revive.mjs resume`, so Revive vets the folder and transcript and
// types its own resume command. The old record is then removed.
//
// Limits: only the last screen survives in the core, not scrollback; a shell's
// running command is not restored; panes return as Herdr's default splits.

import { exec, hc, run, spaces, panes, notify, appHome } from "herdr";

// Killed on purpose by other mods, not by closing a pane.
const SKIP_LABELS = ["herdr-nvim.sidebar", "my-sidebar.archive"];
// Terminals of one tab.close die within this of each other.
const SAME_CLOSE_MS = 3000;
const REVIVE = () => `${appHome()}/mods/revive/revive.mjs`;
const TRANSCRIPTS = () => `${appHome()}/mods/my-reopen/transcripts.mjs`;

export async function hcJson(args) {
  // Right after the subcommand: anything after `run`'s argv belongs to the program.
  const r = await hc([args[0], "--json", ...args.slice(1)]);
  if (r.code !== 0) throw new Error(r.stderr.trim() || `hc ${args[0]} failed`);
  return JSON.parse(r.stdout);
}

/** Killed Herdr terminals on this computer, newest first. */
export async function closedTerminals() {
  const { terminals = [] } = await hcJson(["ls", "--all"]);
  const finished = terminals.filter((t) => t.state === "finished" && !String(t.address).includes("/"));
  const full = await Promise.all(finished.map((t) => hcJson(["get", t.address]).catch(() => null)));
  return full
    .filter((t) => t?.reason === "killed" && t.labels?.["herdr.space"] && t.labels?.["herdr.tab"])
    .filter((t) => !SKIP_LABELS.some((k) => k in t.labels))
    .sort((a, b) => b.finished_ms - a.finished_ms);
}

/** "Space / Tab" from Herdr's `where` label, split at the last separator. */
export function names(t) {
  const where = t.labels?.where ?? "";
  const i = where.lastIndexOf(" / ");
  return i < 0 ? { space: where, tab: "" } : { space: where.slice(0, i), tab: where.slice(i + 3) };
}

/**
 * Closed terminals (newest first) grouped by the close that killed them, newest
 * close first. A group's `lead` is its newest terminal; `terminals` are in the
 * order they were made, so they come back in the same order.
 */
export function closes(closed) {
  const groups = [];
  for (const t of closed) {
    const tab = t.labels["herdr.tab"];
    const g = groups.find((g) => g.tab === tab && g.lead.finished_ms - t.finished_ms < SAME_CLOSE_MS);
    if (g) g.terminals.push(t);
    else groups.push({ id: t.address, tab, lead: t, terminals: [t] });
  }
  for (const g of groups) g.terminals.sort((a, b) => a.created_ms - b.created_ms);
  return groups;
}

const isShell = (path) => /(^|\/)(zsh|bash|fish|sh)$/.test(path ?? "");

/** The agent a closed terminal held (Revive's record), or null for a shell. */
export const agentOf = (t) => (t.labels["revive.session"] ? t.labels["revive.agent"] || "agent" : null);

/** What to start in place of `t`: a login shell, in the agent's folder if it held one. */
function plan(t) {
  const shell = isShell(t.argv?.[0]) ? t.argv[0] : "/bin/zsh";
  const revive = Object.entries(t.labels).filter(([k]) => k.startsWith("revive."));
  const agent = agentOf(t);
  return { argv: [shell, "-l"], cwd: (agent && t.labels["revive.cwd"]) || t.cwd, agent, revive };
}

/** Put one close (from `closes`) back, focus it, and say so. `left`: closes still in history after it. */
export async function restore(group, left, cx) {
  const last = group.lead;
  const spaceId = last.labels["herdr.space"];
  const tabId = last.labels["herdr.tab"];
  const space = spaces().find((s) => s.id === spaceId);
  const tabOpen = !!space?.tabs.some((t) => t.id === tabId);
  const { space: spaceName, tab: tabName } = names(last);

  const started = [];
  const resumes = [];
  for (const t of group.terminals) {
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

  const n = group.terminals.length;
  const what = n > 1 ? `${n} panes` : resumes.length ? "agent session" : "shell";
  notify({
    title: `Reopened ${what}`,
    body: `${tabName || spaceName}${left ? ` · ${left} more closed` : ""}`,
    level: "success",
    timeout: 3000,
  });
}

/** A closed terminal's last screen, without the blank rows and the shell's hangup warning. */
export async function lastScreen(address) {
  const r = await hc(["read", address]);
  const lines = r.stdout
    .replace(/zsh:\d+: warning: \d+ jobs? SIGHUPed/g, "")
    .split("\n")
    .map((l) => l.trimEnd());
  const out = [];
  for (const l of lines) if (l || (out.length && out[out.length - 1])) out.push(l);
  while (out.length && !out[out.length - 1]) out.pop();
  return out.join("\n");
}

/**
 * Claude Code's own summary of each agent session in `terminals`: its title,
 * the last prompt and the agent's last reply, keyed by session id. Other agents
 * keep no transcript we read, and get nothing.
 */
export async function summaries(terminals) {
  const sessions = new Map();
  for (const t of terminals)
    if (agentOf(t) === "claude") sessions.set(t.labels["revive.session"], t.labels["revive.cwd"] || t.cwd || "");
  if (!sessions.size) return {};
  const r = await exec("node", [TRANSCRIPTS(), JSON.stringify([...sessions].map(([session, cwd]) => ({ session, cwd })))], {
    timeout: 20000,
  });
  if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim() || "couldn't read the transcripts");
  return JSON.parse(r.stdout);
}
