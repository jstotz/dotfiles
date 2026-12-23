// Agent subscription limits, read from CodexBar's CLI (`codexbar usage` and `codexbar
// cost`). Pure: no Herdr imports, so tests/my-sidebar-usage.test.ts runs it under bun.

// `agent` matches the program key or reported app of a live agent. `sessions` are the
// folders (under home) where the agent writes its sessions, and `names` the files that
// count as one. `rows` name CodexBar's three windows where their length doesn't.
export const PROVIDERS = [
  { id: "claude", name: "Claude", agent: /^claude/, sessions: [".claude/projects"], names: "*.jsonl", rows: { tertiary: "Sonnet weekly" } },
  { id: "codex", name: "Codex", agent: /^codex/, sessions: [".codex/sessions"], names: "*.jsonl", rows: {} },
  {
    id: "gemini",
    name: "Gemini",
    agent: /^gemini/,
    sessions: [".gemini/tmp"],
    names: "session-*.json*",
    rows: { primary: "Pro", secondary: "Flash", tertiary: "Flash Lite" },
  },
];

export const WARN = 75;
export const CRITICAL = 90;
const MINUTE = 60000;
const DAY = 24 * 60;

const windowName = (minutes) =>
  minutes === 300 ? "Session" : minutes === 7 * DAY ? "Weekly" : minutes >= DAY ? `${Math.round(minutes / DAY)}-day` : "Limit";

function readWindow(raw, title, main) {
  if (!raw || typeof raw.usedPercent !== "number") return null;
  const resetsAt = Date.parse(raw.resetsAt ?? "");
  return {
    title,
    main,
    used: Math.min(100, Math.max(0, raw.usedPercent)),
    minutes: raw.windowMinutes ?? null,
    resetsAt: Number.isFinite(resetsAt) ? resetsAt : null,
  };
}

/** One provider's `codexbar usage --json` output: `{plan, windows}`, or throws why not. */
export function readUsage(provider, stdout) {
  let entry;
  try {
    entry = JSON.parse(stdout).find((e) => e.provider === provider.id);
  } catch {
    throw new Error("CodexBar gave no readable answer");
  }
  if (entry?.error) throw new Error(entry.error.message ?? "CodexBar failed");
  const usage = entry?.usage;
  if (!usage) throw new Error("CodexBar has no usage for this provider");
  const windows = ["primary", "secondary", "tertiary"]
    .map((k) => readWindow(usage[k], provider.rows[k] ?? windowName(usage[k]?.windowMinutes), !(provider.id === "claude" && k === "tertiary")))
    .concat((usage.extraRateWindows ?? []).map((e) => readWindow(e.window, e.title ?? e.id, false)))
    .filter(Boolean);
  // An account can have no session limit (claude.ai then reports none). CodexBar's `claude`
  // fallback repeats the weekly percent there, with no reset time: not a session reading.
  const session = windows.find((w) => provider.id === "claude" && w.title === "Session" && !w.resetsAt);
  if (session) session.used = null;
  if (!windows.length) throw new Error("CodexBar reported no limits");
  // Claude's login method can be an organization's name, so only a known plan word counts.
  const plan = entry.openaiDashboard?.accountPlan ?? usage.loginMethod ?? "";
  return { plan: /\b(free|plus|pro|max|team|business|enterprise)\b/i.test(plan) ? plan.replace(`${provider.name} `, "") : null, windows };
}

/** `codexbar cost --json` output as today's and 30 days' totals and the most used model, or null. */
export function readCost(provider, stdout) {
  let entry;
  try {
    entry = JSON.parse(stdout).find((e) => e.provider === provider.id);
  } catch {
    return null;
  }
  if (!entry || entry.error || typeof entry.last30DaysTokens !== "number") return null;
  const models = new Map();
  for (const day of entry.daily ?? [])
    for (const m of day.modelBreakdowns ?? []) models.set(m.modelName, (models.get(m.modelName) ?? 0) + (m.totalTokens ?? 0));
  const top = [...models].sort((a, b) => b[1] - a[1])[0];
  return {
    today: { tokens: entry.sessionTokens ?? 0, cost: entry.sessionCostUSD ?? null },
    month: { tokens: entry.last30DaysTokens, cost: entry.last30DaysCostUSD ?? null },
    topModel: top?.[0] ?? null,
  };
}

/** `windows` with a reset time CodexBar left out this time filled in from the last reading. */
export function keepResets(windows, last, now) {
  return windows.map((w) => {
    const old = last?.find((o) => o.title === w.title);
    return w.used !== null && !w.resetsAt && old?.resetsAt > now ? { ...w, resetsAt: old.resetsAt } : w;
  });
}

/** A reading whose window has since reset says nothing about the new window. */
export const expired = (w, now) => w.resetsAt !== null && w.resetsAt <= now;

/** The fullest of the limits that cover every model, in percent, or null when none is current. */
export function headline(windows, now) {
  const current = windows.filter((w) => w.main && w.used !== null && !expired(w, now)).map((w) => w.used);
  return current.length ? Math.max(...current) : null;
}

export const level = (used) => (used >= CRITICAL ? "critical" : used >= WARN ? "warn" : "ok");

/**
 * Whether a window lasts until it resets at the average rate so far: `elapsed` (percent of
 * its time gone), `projected` (percent used by the reset) and `runsOutAt` when that is over
 * 100. Null without a reset time, or too early in the window for an average to mean much.
 */
export function pace(w, now) {
  if (w.used === null || !w.resetsAt || !w.minutes || expired(w, now)) return null;
  const length = w.minutes * MINUTE;
  const gone = now - (w.resetsAt - length);
  if (gone < length * 0.03) return null;
  const projected = (w.used * length) / gone;
  return {
    elapsed: Math.min(100, (gone / length) * 100),
    projected,
    runsOutAt: projected > 100 ? now + ((100 - w.used) * gone) / w.used : null,
  };
}

/** "5d 6h", "2h 10m", "4m". */
export function span(ms) {
  const m = Math.max(0, Math.round(ms / MINUTE));
  const [d, h] = [Math.floor(m / DAY), Math.floor((m % DAY) / 60)];
  if (d) return h ? `${d}d ${h}h` : `${d}d`;
  if (h) return m % 60 ? `${h}h ${m % 60}m` : `${h}h`;
  return m ? `${m}m` : "under 1m";
}

export function paceText(w, now) {
  if (w.used >= 100) return "Limit reached";
  const p = pace(w, now);
  if (!p) return null;
  if (p.runsOutAt) return `Runs out in ~${span(p.runsOutAt - now)}, ${span(w.resetsAt - p.runsOutAt)} before reset`;
  return `Lasts until reset, at ~${Math.round(p.projected)}% used`;
}

/** 1234567 as "1.2M". */
export function count(n) {
  for (const [size, unit] of [[1e9, "B"], [1e6, "M"], [1e3, "K"]])
    if (n >= size) return `${(n / size).toFixed(n >= size * 100 ? 0 : 1)}${unit}`;
  return String(n);
}
