// Whose move an open PR waits on: its author, its reviewers, or nobody (checks running).
// Pure: no Herdr imports, so tests/my-sidebar-turn.test.ts runs it under bun.
//
// The PR is pr-status.js's (pr-query.js normalizes it). The author's last word is the
// later of the head commit and the author's own latest review (replying to review
// threads makes one), so answering a comment without pushing counts as an answer.
// A reviewer who asked for changes owes nothing more until the author asks them again:
// pushing or replying only leaves the author owing that request.
// Bots' reviews are left out: they never wait on anybody, and few want a reply.
import { checksStatus } from "./checks.js";

const same = (a, b) => Boolean(a && b) && a.toLowerCase() === b.toLowerCase();
const later = (a, b) => ((a ?? "") > (b ?? "") ? a : b);
const list = (names) => names.map((n) => `@${n}`).join(", ");

/**
 * Each party an open PR waits on, as [{ on: [names], you, reason }]: empty when it waits
 * on no one we can name (closed, merged, or nothing known). The author and the reviewers
 * can owe a move at once (failing checks while a review is still requested), so each
 * gets its own turn, the author's first. `on` is empty while only checks are running.
 * `me`: my login; `you` says the turn is mine.
 */
export function prTurns(pr, me) {
  if (pr?.state !== "OPEN") return [];
  const author = pr.author?.login ?? "";
  const turn = (on, reason) => ({ on, you: on.some((n) => same(n, me)), reason });
  const toAuthor = (reason) => turn(author ? [author] : [], reason);

  const reviews = (pr.latestReviews ?? []).filter((r) => r.author?.login && r.author.__typename !== "Bot");
  const authorAt = reviews
    .filter((r) => same(r.author.login, author))
    .reduce((at, r) => later(at, r.submittedAt), pr.committedAt ?? "");
  const others = reviews.filter((r) => !same(r.author.login, author));
  const newer = (r) => (r.submittedAt ?? "") > authorAt;
  // A team request names the team: which of its members will answer isn't known.
  const requested = (pr.reviewRequests ?? []).map((r) => r.login ?? r.name).filter(Boolean);
  const asked = (name) => requested.some((n) => same(n, name));

  const changes = others.filter((r) => r.state === "CHANGES_REQUESTED" && !asked(r.author.login));
  const unanswered = changes.filter(newer).map((r) => r.author.login);
  const comments = others.filter((r) => r.state === "COMMENTED" && newer(r)).map((r) => r.author.login);

  // Queued to merge: GitHub merges it, unless the queue drops it.
  if (pr.mergeQueueEntry && pr.mergeQueueEntry.state !== "UNMERGEABLE") return [turn([], "In merge queue")];

  // What the author owes, in order of what blocks most.
  const checks = checksStatus(pr);
  let owed = null;
  if (pr.isDraft) owed = "Draft";
  else if (pr.mergeStateStatus === "DIRTY") owed = "Resolve conflicts";
  else if (checks.failed) owed = "Fix failing checks";
  else if (unanswered.length) owed = `Address changes requested by ${list(unanswered)}`;
  else if (comments.length) owed = `Reply to ${list(comments)}`;
  else if (changes.length) owed = `Re-request review from ${list(changes.map((r) => r.author.login))}`;

  // Reviewers owe theirs whatever the author owes: drafts ask for early feedback too.
  // Only a pending request puts a reviewer on the hook, re-reviews included.
  const reviewTurn = requested.length ? turn(requested, "Review requested") : null;

  if (owed) return [toAuthor(owed), ...(reviewTurn ? [reviewTurn] : [])];
  if (reviewTurn) return [reviewTurn];
  // GitHub merges it once checks pass, unless the branch must be brought up to date first.
  if (pr.autoMergeRequest && pr.mergeStateStatus !== "BEHIND") return [turn([], "Auto-merge enabled")];
  if (checks.pending) return [turn([], "Checks running")];
  if (pr.mergeStateStatus === "BEHIND") return [toAuthor("Update the branch")];
  const approved = pr.reviewDecision === "APPROVED" || (!pr.reviewDecision && pr.mergeStateStatus === "CLEAN");
  if (approved) return [toAuthor("Merge")];
  if (pr.reviewDecision === "REVIEW_REQUIRED") return [toAuthor("Request a review")];
  return [];
}

/** One line per turn, mine first: "Waiting on you · Review requested\nWaiting on @a · Draft". */
export function turnText(turns, me) {
  const line = (turn) => {
    if (!turn.on.length) return turn.reason;
    const names = turn.on.map((n) => (same(n, me) ? "you" : `@${n}`));
    return `Waiting on ${[...new Set(names)].join(", ")} · ${turn.reason}`;
  };
  return [...turns.filter((t) => t.you), ...turns.filter((t) => !t.you)].map(line).join("\n");
}

/** Whether any turn is mine. */
export const yourTurn = (turns) => turns.some((t) => t.you);

/** The badge's short form: "you" when any turn is mine, else the first turn's "@alice" or "@alice +2", or "" while checks run. */
export function turnLabel(turns, me, max = 12) {
  if (yourTurn(turns)) return "you";
  const on = turns.find((t) => t.on.length)?.on;
  if (!on) return "";
  const first = on[0].length > max ? `${on[0].slice(0, max - 1)}…` : on[0];
  return on.length > 1 ? `@${first} +${on.length - 1}` : `@${first}`;
}
