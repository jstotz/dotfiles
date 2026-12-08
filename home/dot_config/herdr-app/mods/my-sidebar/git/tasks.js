// Any PR or issue as a task, from a link: what my-sidebar-tasks' `start` (agents,
// scripts) hands the sidebar, which makes its space as the Tasks tab's Start does
// (git/start.js). Pure: no Herdr imports, so tests/my-sidebar-tasks.test.ts runs it.
import { readReviewNode } from "./reviews.js";
import { readIssueNode } from "./issues.js";

/**
 * { repository, number } from a PR or issue URL or owner/repo#N (GitHub says which
 * it is). Null when it's neither.
 */
export function parseTaskRef(text) {
  const s = String(text ?? "").trim();
  const url = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/(pull|issues)\/([1-9]\d*)(?:[/?#].*)?$/.exec(s);
  if (url) return { repository: url[1], number: Number(url[3]) };
  const full = /^([\w.-]+\/[\w.-]+)#([1-9]\d*)$/.exec(s);
  return full ? { repository: full[1], number: Number(full[2]) } : null;
}

/** The query for one task: the PR or issue at that number, and my login. */
export function taskQuery({ repository, number }) {
  const [owner, name] = repository.split("/");
  return `query {
  viewer { login }
  repository(owner: ${JSON.stringify(owner)}, name: ${JSON.stringify(name)}) {
    issueOrPullRequest(number: ${number}) {
      __typename
      ... on PullRequest {
        number title url headRefName updatedAt state isDraft
        author { login }
        repository { nameWithOwner }
        latestReviews(first: 20) { nodes { author { login } state } }
      }
      ... on Issue {
        number title url updatedAt state
        author { login }
        repository { nameWithOwner }
        labels(first: 5) { nodes { name } }
        closedByPullRequestsReferences(first: 5, includeClosedPrs: false) { nodes { number } }
      }
    }
  }
}`;
}

/** The task from taskQuery's answer, as the Tasks tab lists it. Throws when there's none. */
export function readTask(response, ref) {
  const node = response?.data?.repository?.issueOrPullRequest;
  if (!node) throw new Error(response?.errors?.[0]?.message ?? `No PR or issue ${ref.repository}#${ref.number}`);
  const me = response.data.viewer?.login;
  // GitHub's own word wins over the link's: /issues/N redirects to a PR.
  return node.__typename === "PullRequest" ? readReviewNode(node, "requested", me) : readIssueNode(node, me);
}
