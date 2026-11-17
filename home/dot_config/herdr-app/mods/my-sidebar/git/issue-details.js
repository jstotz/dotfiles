// Every detail the Issues panel (the my-issues mod) shows for some issues: one GraphQL
// query and reading its answer. The coordinator (github.js) asks it when my-issues
// writes gh.want.issues; my-issues reads the answer from gh.issues. Pure: no Herdr
// imports, so tests/my-issues.test.ts runs it under bun.

const ISSUE_FIELDS = `fragment Issue on Issue {
  number title url state stateReason body createdAt updatedAt
  author { login }
  labels(first: 10) { nodes { name color } }
  assignees(first: 10) { nodes { login } }
  milestone { title }
  closedByPullRequestsReferences(first: 5, includeClosedPrs: true) { nodes { number title url state isDraft } }
  comments(last: 30) { totalCount nodes { id author { login } body createdAt } }
}`;

const REF = /^([\w.-]+)\/([\w.-]+)#([1-9]\d*)$/;

/** The query for these "owner/repo#N" refs: one alias per ref, `i0`, `i1`…; bad refs are skipped. */
export function buildIssueQuery(refs) {
  const { fields, fragments } = buildIssueFields(refs);
  return `query {\n${fields}\n}\n${fragments}`;
}

/** buildIssueQuery's parts, for the coordinator (github.js) to batch with other asks. */
export function buildIssueFields(refs) {
  const parts = refs
    .map((ref, i) => {
      const m = REF.exec(ref);
      return m && `  i${i}: repository(owner: ${JSON.stringify(m[1])}, name: ${JSON.stringify(m[2])}) { issue(number: ${m[3]}) { ...Issue } }`;
    })
    .filter(Boolean);
  return { fields: parts.join("\n"), fragments: ISSUE_FIELDS };
}

/** ref -> the issue (plain arrays), or { error } when GitHub couldn't answer for it. */
export function readIssues(response, refs) {
  const failures = new Map();
  for (const e of response?.errors ?? []) if (e.path?.[0]) failures.set(e.path[0], e.message);
  const global = (response?.errors ?? []).find((e) => !e.path?.length);
  if (global && !response.data) throw new Error(global.message);
  const out = {};
  refs.forEach((ref, i) => {
    const m = REF.exec(ref);
    if (!m) return (out[ref] = { error: `Not an issue: ${ref}` });
    const node = response?.data?.[`i${i}`]?.issue;
    if (!node) return (out[ref] = { error: failures.get(`i${i}`) ?? `No issue ${ref} on GitHub` });
    out[ref] = {
      ...node,
      ref,
      repository: `${m[1]}/${m[2]}`,
      author: node.author?.login ?? "ghost",
      labels: node.labels?.nodes ?? [],
      assignees: (node.assignees?.nodes ?? []).map((a) => a.login),
      milestone: node.milestone?.title ?? null,
      prs: node.closedByPullRequestsReferences?.nodes ?? [],
      closedByPullRequestsReferences: undefined,
      commentCount: node.comments?.totalCount ?? 0,
      comments: (node.comments?.nodes ?? []).map((c) => ({ ...c, author: c.author?.login ?? "ghost" })),
    };
  });
  return out;
}
