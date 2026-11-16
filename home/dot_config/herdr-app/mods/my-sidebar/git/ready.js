// Whether a space's work is done and its worktree can be archived. Pure: no Herdr
// imports, so tests/my-sidebar-ready.test.ts runs it under bun.
//
// Ready when the space's PRs (pr-status.js finds them: its open ones, or else its
// latest) are all done: each merged, or written by someone else and approved by
// `me` (my latest review on it is APPROVED and no new review is requested from
// me). A PR closed without merging isn't done. Callers add the space's own
// conditions: a linked worktree, no agent working or blocked.

// The ready list in shared state (the sidebar publishes it; the footer and its dialog
// read it). The sidebar also writes it to <app home>/data/my-sidebar/ready.json for
// my-sidebar-ready (agents).
export const READY_KEY = "my-sidebar.ready";

const same = (a, b) => Boolean(a && b) && a.toLowerCase() === b.toLowerCase();

/** Why one PR is done, or null. */
export function prDone(pr, me) {
  if (pr.state === "MERGED") return `Merged #${pr.number}`;
  if (pr.state !== "OPEN" || !me || same(pr.author?.login, me)) return null;
  const mine = (pr.latestReviews ?? []).filter((r) => same(r.author?.login, me));
  // latestReviews holds each reviewer's latest; keep the newest of mine if several.
  const latest = mine.sort((a, b) => (b.submittedAt ?? "").localeCompare(a.submittedAt ?? ""))[0];
  if (latest?.state !== "APPROVED") return null;
  // Asked again (the author's way of saying it changed a lot): my approval no longer settles it.
  if ((pr.reviewRequests ?? []).some((r) => same(r.login, me))) return null;
  return `You approved #${pr.number}`;
}

/** Why all of a space's PRs are done ("Merged #12 · You approved #14"), or null. */
export function prsDone(prs, me) {
  if (!prs?.length) return null;
  const reasons = prs.map((pr) => prDone(pr, me));
  return reasons.every(Boolean) ? reasons.join(" · ") : null;
}

/** What archiving would lose, from the checkout's git: uncommitted files, unpushed commits. */
export function warnings(git) {
  const out = [];
  if (git?.dirty > 0) out.push(git.dirty === 1 ? "1 uncommitted change" : `${git.dirty} uncommitted changes`);
  if (git?.ahead > 0) out.push(git.ahead === 1 ? "1 unpushed commit" : `${git.ahead} unpushed commits`);
  return out;
}
