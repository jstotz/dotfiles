// One GraphQL query for every issue the Issues panel shows, and reading its answer.
// Pure: no Herdr imports, so tests/my-issues.test.ts runs it under bun.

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
  const parts = refs
    .map((ref, i) => {
      const m = REF.exec(ref);
      return m && `  i${i}: repository(owner: ${JSON.stringify(m[1])}, name: ${JSON.stringify(m[2])}) { issue(number: ${m[3]}) { ...Issue } }`;
    })
    .filter(Boolean);
  return `query {\n${parts.join("\n")}\n}\n${ISSUE_FIELDS}`;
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

/** "3d ago" and the like. */
export function ago(iso, now = Date.now()) {
  const s = Math.max(0, (now - Date.parse(iso)) / 1000);
  if (!isFinite(s)) return "";
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d ago`;
  const d = new Date(iso);
  const month = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ")[d.getMonth()];
  return d.getFullYear() === new Date(now).getFullYear() ? `${month} ${d.getDate()}` : `${month} ${d.getDate()}, ${d.getFullYear()}`;
}
