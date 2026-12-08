// The PRs I review, and the spaces that hold them. Pure: no Herdr imports, so
// tests/my-sidebar-reviews.test.ts runs it under bun.
//
// work-spaces.js asks GitHub for them; the sidebar matches them to the PRs its
// spaces track (pr-status.js) and publishes them with my assigned issues
// (issues.js) under TASKS_KEY, which the Tasks tab (views/tasks.js) draws.
// Reviews come in two sections:
//   requested  open PRs that ask me, by name, for a review, drafts included: an
//              early ask is still mine to see, and the row says it's a draft
//   reviewed   open PRs I've reviewed that no longer ask me: GitHub drops a request
//              once I review, and their spaces should stay a click away until they close

export const TASKS_KEY = "my-sidebar.tasks";

const OPEN = "is:open is:pr archived:false";
export const REQUESTED_SEARCH = `${OPEN} user-review-requested:@me`;
export const REVIEWED_SEARCH = `${OPEN} reviewed-by:@me -author:@me`;

const FIELDS = `nodes { ... on PullRequest {
      number title url headRefName updatedAt isDraft
      author { login }
      repository { nameWithOwner }
      latestReviews(first: 20) { nodes { author { login } state } }
    } }`;

// The two searches, for the coordinator (github.js) to batch with other asks.
export const REVIEW_FIELDS = `  requested: search(query: ${JSON.stringify(REQUESTED_SEARCH)}, type: ISSUE, first: 50) {
    ${FIELDS}
  }
  reviewed: search(query: ${JSON.stringify(REVIEWED_SEARCH)}, type: ISSUE, first: 30) {
    ${FIELDS}
  }`;

export const REVIEW_QUERY = `query {\n  viewer { login }\n${REVIEW_FIELDS}\n}`;

/** One PR's identity across repositories: "owner/repo#12", case-folded. */
export const prId = (repository, number) => `${String(repository).toLowerCase()}#${number}`;

const same = (a, b) => Boolean(a && b) && a.toLowerCase() === b.toLowerCase();

/** A PR from GitHub as a review task. `me`: my login, to find my latest review. */
export function readReviewNode(n, section, me) {
  const mine = (n.latestReviews?.nodes ?? []).find((r) => same(r.author?.login, me));
  return {
    id: prId(n.repository.nameWithOwner, n.number),
    kind: "review",
    section,
    repository: n.repository.nameWithOwner,
    number: n.number,
    title: n.title ?? "",
    url: n.url,
    author: n.author?.login ?? "",
    branch: n.headRefName ?? "",
    updatedAt: n.updatedAt ?? "",
    draft: Boolean(n.isDraft),
    review: mine?.state ?? null, // my latest review: APPROVED, CHANGES_REQUESTED, COMMENTED…
  };
}

/** Requested PRs, then reviewed ones, each newest first. Throws GitHub's error. */
export function readReviewResponse(response) {
  const data = response?.data;
  if (response?.errors?.length && !data?.requested) throw new Error(response.errors[0].message);
  if (!Array.isArray(data?.requested?.nodes)) throw new Error("GitHub sent no search results");
  const me = data.viewer?.login;
  const take = (search, section) =>
    (search?.nodes ?? [])
      .filter((n) => n?.number && n.repository?.nameWithOwner)
      .map((n) => readReviewNode(n, section, me))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const requested = take(data.requested, "requested");
  // Asked again after I reviewed: it's requested, not reviewed.
  const asked = new Set(requested.map((r) => r.id));
  return [...requested, ...take(data.reviewed, "reviewed").filter((r) => !asked.has(r.id))];
}

/**
 * Where to make a PR's worktree: a checkout of its repository that a space has open.
 * `checkouts` is [{ folder, machine, repositories, linked }]. A main checkout beats a
 * worktree, and this computer beats another machine. Null when there's none.
 */
export function checkoutFor(repository, checkouts) {
  const want = String(repository).toLowerCase();
  const rank = (c) => (c.linked ? 1 : 0) + (c.machine ? 2 : 0);
  const found = checkouts
    .filter((c) => c.folder && (c.repositories ?? []).some((r) => r.toLowerCase() === want))
    .sort((a, b) => rank(a) - rank(b))[0];
  return found ? { folder: found.folder, machine: found.machine ?? null } : null;
}

/**
 * Each task (PR or issue) with what the Tasks tab needs: `space`, the id of the space tracking it
 * (`spaceOf`, a Map of prId to space id), or else `checkout`, where Start would make
 * its worktree. `job` is a space being made for it (`jobs`, prId to job state).
 */
export function annotate(prs, spaceOf, jobs, checkouts) {
  return prs.map((pr) => ({
    ...pr,
    space: spaceOf.get(pr.id) ?? null,
    job: jobs[pr.id] ?? null,
    checkout: checkoutFor(pr.repository, checkouts),
  }));
}

/** To do: requested reviews and assigned issues with no space and none being made. */
export const toDo = (list) => list.filter((r) => r.section !== "reviewed" && !r.space && !r.job);

/** The new space's name: "#12 Title", whole (the sidebar wraps a long name). */
export const spaceName = (pr) => `#${pr.number} ${pr.title}`.trim();

/** The prompt template with {{url}}, {{repository}}, {{number}}, {{title}}, {{author}} and {{branch}} filled in. */
export function fillPrompt(template, pr) {
  return template.replace(/\{\{(\w+)\}\}/g, (whole, key) => (key in pr ? String(pr[key] ?? "") : whole)).trim();
}
