// A PR's status checks folded into one state for the marker beside its number. Pure:
// no Herdr imports, so tests/my-sidebar-checks.test.ts runs it under bun.
//
// GitHub's own rollup calls a run that is still going and one that hasn't started
// both PENDING, and calls the whole commit FAILURE as soon as one run fails while
// others still run. The per-state counts (pr-query.js) tell those apart, so:
//   running  any check is still going: it may yet change the outcome
//   failed   any check failed, and none is still going
// A cancelled run counts for nothing: a newer run of the same job usually replaced it
// (a workflow's concurrency cancels the older one), and GitHub's rollup calls the
// whole commit FAILURE over it even when the newer run passed.
//   queued   checks wait to start, none going and none failed
//   passed   every check finished without failing
// Without counts (an answer saved before they were asked for) the rollup decides.

const RUNNING = new Set(["IN_PROGRESS"]);
const QUEUED = new Set(["QUEUED", "PENDING", "WAITING", "REQUESTED", "EXPECTED"]);
const FAILED = new Set(["FAILURE", "ERROR", "TIMED_OUT", "STARTUP_FAILURE", "ACTION_REQUIRED", "STALE"]);
const CANCELLED = new Set(["CANCELLED"]);
const PASSED = new Set(["SUCCESS", "NEUTRAL", "COMPLETED"]);
const SKIPPED = new Set(["SKIPPED"]);
const WORDS = { running: "running", queued: "queued", failed: "failed", passed: "passed", skipped: "skipped", cancelled: "cancelled" };
const ORDER = ["running", "failed", "cancelled", "queued", "passed", "skipped"];

/** checkCounts: [{ state, count }] of check runs, with status contexts' PENDING as running. */
export function readCheckCounts(contexts) {
  if (!contexts) return null;
  const runs = (contexts.checkRunCountsByState ?? []).map(({ state, count }) => ({ state, count }));
  // A commit status says only PENDING, which in practice means its job is running.
  const statuses = (contexts.statusContextCountsByState ?? []).map(({ state, count }) => ({
    state: state === "PENDING" ? "IN_PROGRESS" : state,
    count,
  }));
  return [...runs, ...statuses].filter((c) => c.count > 0);
}

/**
 * Whether a PR's checks have failed, and whether any are still to finish, for its
 * colour and whose turn it is. From the counts when known, else GitHub's rollup.
 */
export function checksStatus(pr) {
  if (!Array.isArray(pr?.checkCounts)) {
    return {
      failed: pr?.checks === "FAILURE" || pr?.checks === "ERROR",
      pending: pr?.checks === "PENDING" || pr?.checks === "EXPECTED",
    };
  }
  const has = (states) => pr.checkCounts.some((c) => states.has(c.state) && c.count > 0);
  return { failed: has(FAILED), pending: has(RUNNING) || has(QUEUED) };
}

/** { state, text } for an open PR's checks, or null with none or for a closed PR. */
export function checksSummary(pr) {
  if (!pr || pr.state !== "OPEN") return null;
  const tally = { running: 0, failed: 0, queued: 0, passed: 0, skipped: 0, cancelled: 0 };
  if (Array.isArray(pr.checkCounts)) {
    for (const { state, count } of pr.checkCounts) {
      if (RUNNING.has(state)) tally.running += count;
      else if (FAILED.has(state)) tally.failed += count;
      else if (CANCELLED.has(state)) tally.cancelled += count;
      else if (QUEUED.has(state)) tally.queued += count;
      else if (PASSED.has(state)) tally.passed += count;
      else if (SKIPPED.has(state)) tally.skipped += count;
    }
  } else {
    const fallback = { PENDING: "running", EXPECTED: "queued", FAILURE: "failed", ERROR: "failed", SUCCESS: "passed" };
    const state = fallback[pr.checks];
    return state ? { state, text: `Checks ${WORDS[state]}` } : null;
  }
  // Skipped checks alone still let the PR through, as GitHub counts them.
  const state = tally.running
    ? "running"
    : tally.failed
      ? "failed"
      : tally.queued
        ? "queued"
        : tally.passed || tally.skipped
          ? "passed"
          : null;
  if (!state) return null;
  // `counts`: each state with any, in ORDER, for a card that colours them one by one.
  const counts = ORDER.filter((s) => tally[s]).map((s) => ({ state: s, count: tally[s], word: WORDS[s] }));
  return { state, text: `Checks: ${counts.map((c) => `${c.count} ${c.word}`).join(", ")}`, counts };
}
