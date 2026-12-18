// Builds one GraphQL request for every checkout's PR lookup and reads its answer.
// Pure: no Herdr imports, so tests/my-sidebar-pr-query.test.ts runs it under bun.
//
// One aliased query per poll costs a point or two of GitHub's 5000/hour GraphQL
// budget however many checkouts there are. A `gh pr list` per checkout cost
// several points each (it asks for 100 PRs with every check run), which ran the
// budget out. Keep the page sizes small: the cost grows with them.

import { readCheckCounts } from "./checks.js";

// How many PRs to read per head branch. The newest few are enough: forks' PRs from
// a same-named branch are dropped afterwards, and a reused branch shows its newest.
const HEAD_PRS = 10;

// Only the overall check state and counts per state, not every check run: that list
// is most of the cost. `contexts(first: 0)` asks for the counts alone.
const PR_FIELDS = `fragment PR on PullRequest {
  id number title url state isDraft headRefName updatedAt reviewDecision mergeStateStatus
  mergeQueueEntry { state position }
  autoMergeRequest { enabledAt }
  headRepository { nameWithOwner }
  author { login }
  latestReviews(first: 20) { nodes { author { login __typename } state submittedAt } }
  reviewRequests(first: 20) { nodes { requestedReviewer { ... on User { login } ... on Team { name } } } }
  commits(last: 1) { nodes { commit { committedDate statusCheckRollup {
    state
    contexts(first: 0) { checkRunCountsByState { state count } statusContextCountsByState { state count } }
  } } } }
  closingIssuesReferences(first: 10) { nodes { number repository { nameWithOwner } } }
}`;

const REPOSITORY = /^([\w.-]+)\/([\w.-]+)$/;

/**
 * A target is { repository, number } (a bound PR) or { repositories, branch }.
 * Returns the query text and, per target, the [repo alias, field alias] pairs
 * holding its answer. Identical requests from several checkouts are asked once.
 */
export function buildPRQuery(targets) {
  const { fields, fragments, paths } = buildPRFields(targets);
  return { query: `query {\n  viewer { login }\n${fields}\n}\n${fragments}`, paths };
}

/** buildPRQuery's parts, for the coordinator (github.js) to batch with other asks. */
export function buildPRFields(targets) {
  const repos = new Map(); // repository -> { alias, fields: Map(request -> { alias, text }) }
  const field = (repository, request, text) => {
    const [, owner, name] = REPOSITORY.exec(repository) ?? [];
    if (!owner) throw new Error(`Invalid repository ${repository}`);
    if (!repos.has(repository)) repos.set(repository, { alias: `r${repos.size}`, owner, name, fields: new Map() });
    const repo = repos.get(repository);
    if (!repo.fields.has(request)) repo.fields.set(request, { alias: `f${repo.fields.size}`, text });
    return [repo.alias, repo.fields.get(request).alias];
  };
  const paths = targets.map((target) =>
    target.number
      ? [field(target.repository, `#${target.number}`, `pullRequest(number: ${Number(target.number)}) { ...PR }`)]
      : target.repositories.map((repository) =>
          field(
            repository,
            `head:${target.branch}`,
            // JSON string syntax is valid GraphQL string syntax, escapes included.
            `pullRequests(headRefName: ${JSON.stringify(target.branch)}, first: ${HEAD_PRS}, ` +
              "states: [OPEN, CLOSED, MERGED], orderBy: { field: UPDATED_AT, direction: DESC }) { nodes { ...PR } }",
          ),
        ),
  );
  const body = [...repos.values()]
    .map(
      (repo) =>
        `  ${repo.alias}: repository(owner: ${JSON.stringify(repo.owner)}, name: ${JSON.stringify(repo.name)}) {\n` +
        [...repo.fields.values()].map((f) => `    ${f.alias}: ${f.text}`).join("\n") +
        "\n  }",
    )
    .join("\n");
  return { fields: body, fragments: PR_FIELDS, paths };
}

/** The shape the sidebar always used (gh pr --json): plain arrays, a flat check list. */
export function normalizePR(node, repository) {
  return {
    ...node,
    repository,
    latestReviews: node.latestReviews?.nodes ?? [],
    reviewRequests: (node.reviewRequests?.nodes ?? []).map((r) => r.requestedReviewer ?? {}),
    checks: node.commits?.nodes?.[0]?.commit?.statusCheckRollup?.state ?? null,
    // How many checks are in each state (git/checks.js), for the marker beside its number.
    checkCounts: readCheckCounts(node.commits?.nodes?.[0]?.commit?.statusCheckRollup?.contexts),
    // When the head commit was made (a rebase or amend renews it): the author's last push, near enough.
    committedAt: node.commits?.nodes?.[0]?.commit?.committedDate ?? null,
    commits: undefined,
    // The issues it closes ("Closes #12"), as "owner/repo#12": the sidebar links them to its space.
    closes: (node.closingIssuesReferences?.nodes ?? [])
      .filter((i) => i?.number && i.repository?.nameWithOwner)
      .map((i) => `${i.repository.nameWithOwner}#${i.number}`),
    closingIssuesReferences: undefined,
  };
}

/**
 * Each target's PRs, or an error message when a part it needs failed. A missing
 * repository or bound PR fails only the checkouts that asked for it.
 */
export function readPRResponse(response, targets, paths) {
  const failures = new Map(); // "alias" or "alias.field" -> message
  for (const error of response.errors ?? []) {
    const path = (error.path ?? []).slice(0, 2).join(".");
    if (path) failures.set(path, error.message);
  }
  // A failure without a path is the whole request's (rate limit, bad auth).
  const global = (response.errors ?? []).find((e) => !e.path?.length);
  if (global && !response.data) throw new Error(global.message);

  const repositoryOf = new Map(); // repo alias -> repository name
  for (const [index, target] of targets.entries()) {
    const names = target.number ? [target.repository] : target.repositories;
    paths[index].forEach(([alias], i) => repositoryOf.set(alias, names[i]));
  }

  return targets.map((target, index) => {
    const prs = [];
    for (const [repoAlias, fieldAlias] of paths[index]) {
      const failure =
        failures.get(`${repoAlias}.${fieldAlias}`) ?? failures.get(repoAlias) ?? (global && global.message);
      if (failure) return { error: failure };
      const value = response.data?.[repoAlias]?.[fieldAlias];
      if (value === undefined) return { error: "GitHub returned no answer" };
      const repository = repositoryOf.get(repoAlias);
      if (target.number) {
        if (value) prs.push(normalizePR(value, repository));
        continue;
      }
      const heads = new Set(target.repositories.map((r) => r.toLowerCase()));
      for (const node of value?.nodes ?? []) {
        // Branch names are not unique across forks. Only show PRs whose head
        // repository is one of this checkout's remotes, not somebody else's fork.
        if (node.headRefName === target.branch && heads.has(node.headRepository?.nameWithOwner?.toLowerCase()))
          prs.push(normalizePR(node, repository));
      }
    }
    if (target.number) return { prs };
    const matches = [...new Map(prs.map((pr) => [pr.id ?? `${pr.repository}#${pr.number}`, pr])).values()].sort(
      (a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""),
    );
    // A reused branch should show its current PR, not a historical merged one.
    const open = matches.filter((pr) => pr.state === "OPEN");
    return { prs: open.length ? open : matches.slice(0, 1) };
  });
}
