// The GitHub coordinator's decisions (github.js): what is due, how one query is put
// together from several asks, and what to keep. Pure: no Herdr imports, so
// tests/my-sidebar-github.test.ts runs it under bun.

// Review requests and assigned issues: one search each, at most this often unless forced.
export const TASK_POLL_MS = 120000;
// A send that hasn't finished after this long belonged to a copy that closed mid-send
// (its task was cancelled, so its `finally` never ran): another may start.
export const BUSY_STALE_MS = 45000;

/**
 * Which asks are due now, in the order they go into the query. `prsQueued`: how many
 * checkouts pr-status.js queued. `reviews` and `assigned`: { enabled, force, at }.
 * `issues`: { refs, wantAt, served }, from my-issues' gh.want.issues and what the
 * last answer served. Nothing is due while GitHub's rate limit is spent.
 */
export function dueTopics({ now, pausedUntil = 0, prsQueued = 0, reviews, assigned, issues }) {
  if (now < pausedUntil) return [];
  const due = [];
  if (prsQueued > 0) due.push("prs");
  for (const [name, s] of [
    ["reviews", reviews],
    ["assigned", assigned],
  ])
    if (s?.enabled && (s.force || now - (s.at ?? 0) >= TASK_POLL_MS)) due.push(name);
  if (issues?.refs?.length && (issues.wantAt ?? 0) > (issues.served ?? 0)) due.push("issues");
  return due;
}

/** One query from several asks' { fields, fragments }: one viewer, each fragment once. */
export function composeQuery(parts) {
  const fields = parts.map((p) => p.fields).filter(Boolean).join("\n");
  const fragments = [...new Set(parts.map((p) => p.fragments).filter(Boolean))].join("\n");
  return `query {\n  viewer { login }\n${fields}\n}\n${fragments}`.trimEnd();
}

/** Whether gh's error text, or a GraphQL answer's errors, say the rate limit is spent. */
export function rateLimited(answer) {
  if (typeof answer === "string") return /rate limit/i.test(answer);
  return (answer?.errors ?? []).some((e) => e?.type === "RATE_LIMITED" || /rate limit/i.test(e?.message ?? ""));
}

/** Whether a send that began at `busyAt` still holds the coordinator. */
export const sending = (busyAt, now) => Boolean(busyAt) && now - busyAt < BUSY_STALE_MS;

/** The issue details worth keeping: those for refs some space still shows (case-insensitive). */
export function keepIssues(data, refs) {
  const keep = new Set([...refs].map((r) => String(r).toLowerCase()));
  return Object.fromEntries(Object.entries(data ?? {}).filter(([ref]) => keep.has(ref.toLowerCase())));
}
