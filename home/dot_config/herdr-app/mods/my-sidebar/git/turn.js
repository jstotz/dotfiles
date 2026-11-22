// Whose move an open PR waits on: its author, its reviewers, or nobody (checks running).
// Pure: no Herdr imports, so tests/my-sidebar-turn.test.ts runs it under bun.
//
// The PR is pr-status.js's (pr-query.js normalizes it). The author's last word is the
// later of the head commit and the author's own latest review (replying to review
// threads makes one), so answering a comment without pushing hands the turn back.
// Bots' reviews are left out: they never wait on anybody, and few want a reply.

const same = (a, b) => Boolean(a && b) && a.toLowerCase() === b.toLowerCase();
const later = (a, b) => ((a ?? "") > (b ?? "") ? a : b);
const list = (names) => names.map((n) => `@${n}`).join(", ");

/**
 * { on: [names], you, reason } for an open PR, or null when it waits on no one we can
 * name (closed, merged, or nothing known). `on` is empty while only checks are running.
 * `me`: my login; `you` says the turn is mine.
 */
export function prTurn(pr, me) {
  if (pr?.state !== "OPEN") return null;
  const author = pr.author?.login ?? "";
  const turn = (on, reason) => ({ on, you: on.some((n) => same(n, me)), reason });
  const toAuthor = (reason) => turn(author ? [author] : [], reason);

  if (pr.isDraft) return toAuthor("Draft");
  if (pr.mergeStateStatus === "DIRTY") return toAuthor("Resolve conflicts");
  if (pr.checks === "FAILURE" || pr.checks === "ERROR") return toAuthor("Fix failing checks");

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
  if (unanswered.length) return toAuthor(`Address changes requested by ${list(unanswered)}`);
  // The author pushed or replied since: back to whoever asked for changes, and anyone asked.
  const rereview = [...requested, ...changes.map((r) => r.author.login)];
  if (rereview.length) return turn(rereview, requested.length ? "Review requested" : "Re-review after changes");

  const comments = others.filter((r) => r.state === "COMMENTED" && newer(r)).map((r) => r.author.login);
  if (comments.length) return toAuthor(`Reply to ${list(comments)}`);

  if (pr.checks === "PENDING" || pr.checks === "EXPECTED") return turn([], "Checks running");
  if (pr.mergeStateStatus === "BEHIND") return toAuthor("Update the branch");
  const approved = pr.reviewDecision === "APPROVED" || (!pr.reviewDecision && pr.mergeStateStatus === "CLEAN");
  if (approved) return toAuthor("Merge");
  if (pr.reviewDecision === "REVIEW_REQUIRED") return toAuthor("Request a review");
  return null;
}

/** "Waiting on you · Merge", "Waiting on you, @b · Review requested", "Checks running". */
export function turnText(turn, me) {
  if (!turn) return "";
  if (!turn.on.length) return turn.reason;
  const names = turn.on.map((n) => (same(n, me) ? "you" : `@${n}`));
  return `Waiting on ${[...new Set(names)].join(", ")} · ${turn.reason}`;
}

/** The badge's short form: "you", "@alice", "@alice +2", or "" while checks run. */
export function turnLabel(turn, me, max = 12) {
  if (!turn?.on.length) return "";
  if (turn.you) return "you";
  const first = turn.on[0].length > max ? `${turn.on[0].slice(0, max - 1)}…` : turn.on[0];
  return turn.on.length > 1 ? `@${first} +${turn.on.length - 1}` : `@${first}`;
}
