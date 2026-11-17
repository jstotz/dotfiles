// The issues assigned to me, and how spaces link to them. Pure: no Herdr imports, so
// tests/my-sidebar-issues.test.ts runs it under bun.
//
// work-spaces.js asks GitHub for them; the sidebar matches them to its spaces and
// lists them with my reviews in the Tasks tab (views/tasks.js). It publishes each
// space's issues under SPACE_ISSUES_KEY, for the Issues panel (the my-issues mod).
//
// A space works on any number of issues; a branch has one PR but may close several.
// The sidebar links an issue to a space's checkout two ways:
//   branch.<b>.herdr-issue  multi-valued git config on the checkout's branch, one
//                           "owner/repo#N" per issue. Start writes it, and so do the
//                           space menu's "Link issues…" and my-sidebar-issues (agents).
//   the branch's PR         the issues GitHub says the PR closes ("Closes #N").
import { prId } from "./reviews.js";

// { [space id]: ["owner/repo#N", …] }: what the Issues panel shows for each space.
export const SPACE_ISSUES_KEY = "my-sidebar.space-issues";
// Bumped when a link changes, so the sidebar reads the links again at once.
export const ISSUE_LINKS_KEY = "my-sidebar.issue-links";
export const ISSUE_LINK_CONFIG = "herdr-issue";

export const ASSIGNED_SEARCH = "is:open is:issue archived:false assignee:@me";

// The search, for the coordinator (github.js) to batch with other asks.
export const ISSUE_FIELDS = `  assigned: search(query: ${JSON.stringify(ASSIGNED_SEARCH)}, type: ISSUE, first: 50) {
    nodes { ... on Issue {
      number title url updatedAt
      author { login }
      repository { nameWithOwner }
      labels(first: 5) { nodes { name } }
      closedByPullRequestsReferences(first: 5, includeClosedPrs: false) { nodes { number } }
    } }
  }`;

export const ISSUE_QUERY = `query {\n  viewer { login }\n${ISSUE_FIELDS}\n}`;

/** "owner/repo#12" from 12, #12, owner/repo#12 or an issue URL; null otherwise. */
export function parseIssueRef(text, repository) {
  const s = String(text ?? "").trim();
  const url = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/issues\/([1-9]\d*)\/?(?:[?#].*)?$/.exec(s);
  if (url) return `${url[1]}#${url[2]}`;
  const full = /^([\w.-]+\/[\w.-]+)#([1-9]\d*)$/.exec(s);
  if (full) return `${full[1]}#${full[2]}`;
  const bare = /^#?([1-9]\d*)$/.exec(s);
  return bare && repository ? `${repository}#${bare[1]}` : null;
}

/** The branch Start makes: "login-12-short-title-slug". */
export function issueBranch(login, issue) {
  // Whole words of the title, up to 40 characters.
  let slug = "";
  for (const word of String(issue.title ?? "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)) {
    const next = slug ? `${slug}-${word}` : word;
    if (next.length > 40) break;
    slug = next;
  }
  const who = String(login ?? "").toLowerCase().replace(/[^a-z0-9-]/g, "");
  return [who, issue.number, slug].filter(Boolean).join("-");
}

/** Assigned issues, newest first, each with the branch Start would make. Throws GitHub's error. */
export function readIssueResponse(response) {
  const data = response?.data;
  if (response?.errors?.length && !data?.assigned) throw new Error(response.errors[0].message);
  if (!Array.isArray(data?.assigned?.nodes)) throw new Error("GitHub sent no search results");
  const me = data.viewer?.login;
  return data.assigned.nodes
    .filter((n) => n?.number && n.repository?.nameWithOwner)
    .map((n) => readIssueNode(n, me))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

/** An issue from GitHub as a task, with the branch Start would make for `me`. */
export function readIssueNode(n, me) {
  const issue = {
    id: prId(n.repository.nameWithOwner, n.number),
    kind: "issue",
    section: "assigned",
    repository: n.repository.nameWithOwner,
    number: n.number,
    title: n.title ?? "",
    url: n.url,
    author: n.author?.login ?? "",
    labels: (n.labels?.nodes ?? []).map((l) => l.name).filter(Boolean),
    prs: (n.closedByPullRequestsReferences?.nodes ?? []).map((p) => p.number).filter(Boolean),
    updatedAt: n.updatedAt ?? "",
  };
  return { ...issue, branch: issueBranch(me, issue) };
}

/**
 * Each space's issues, and the space working on each issue. `links` is
 * [{ space, linked, issues }]: a checkout's linked and PR-closed "owner/repo#N" refs.
 * `bySpace` keeps their case (for gh and display), once each; `spaceOf` maps an
 * issue's id to one space, a worktree beating a main checkout.
 */
export function issueSpaces(links) {
  const spaceOf = new Map();
  const bySpace = {};
  for (const { space, linked, issues } of links) {
    const seen = new Set();
    for (const ref of issues) {
      const id = String(ref).toLowerCase();
      if (seen.has(id)) continue;
      seen.add(id);
      (bySpace[space] ??= []).push(ref);
      if (!spaceOf.has(id) || linked) spaceOf.set(id, space);
    }
  }
  return { spaceOf, bySpace };
}
