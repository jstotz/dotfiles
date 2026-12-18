// Stacked PRs (gh stack) shown under the space that looks after them. Pure: no Herdr
// imports, so tests/my-sidebar-stacks.test.ts runs it under bun.
//
// gh stack keeps every stack of a repository in <git common dir>/gh-stack (JSON), its
// branches bottom first, so the sidebar reads it there instead of asking GitHub.
//
// Which space shows which stack PR:
//   - A space claims the stack PR its checkout is on now.
//   - A PR no space is on goes to the nearest claimed layer below it, or to the lowest
//     claimed layer when none is below. So one space parked anywhere in a stack shows the
//     whole stack, while an epic whose every PR has its own space shows one PR per space.
//   - Unclaimed PRs show while open or once merged, so the list shows the stack's
//     progress; closed (abandoned) layers drop out. A layer gh stack has marked merged
//     shows before GitHub answers for its PR.
// Each space lists its PRs in stack order, bottom first, marking the one checked out.

/** The stack holding `branch` in a gh-stack file's text: { id, repository, branches }, or null. */
export function findStack(text, branch) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  // "github.com:owner/name" -> "owner/name"
  const repository = /^github\.com:([\w.-]+\/[\w.-]+)$/.exec(data?.repository ?? "")?.[1];
  if (!repository || !branch) return null;
  for (const stack of data.stacks ?? []) {
    const branches = (stack.branches ?? [])
      .filter((b) => b?.branch)
      .map((b) => ({
        branch: b.branch,
        number: Number(b.pullRequest?.number) || null,
        merged: b.pullRequest?.merged === true,
      }));
    if (branches.some((b) => b.branch === branch))
      return { id: String(stack.id ?? stack.number ?? branches[0].branch), repository, branches };
  }
  return null;
}

/**
 * `spaces`: [{ space, machine, branch, stack }] in sidebar order, where `stack` is a
 * checkout's stack with each branch's PR filled in ({ branch, number, pr }) or null.
 * Returns space id -> [{ branch, number, pr, current, merged }] for spaces showing more than
 * their own PR; other spaces are left out.
 */
export function stackRows(spaces) {
  const stacks = new Map(); // machine + repository + id -> { branches, claims: index -> space }
  for (const s of spaces) {
    if (!s.stack?.branches?.length) continue;
    const key = JSON.stringify([s.machine ?? null, s.stack.repository, s.stack.id]);
    const index = s.stack.branches.findIndex((b) => b.branch === s.branch);
    if (index < 0) continue;
    if (!stacks.has(key)) stacks.set(key, { branches: s.stack.branches, claims: new Map() });
    const entry = stacks.get(key);
    // Two spaces on one branch: the first in the sidebar claims it.
    if (!entry.claims.has(index)) entry.claims.set(index, s.space);
  }

  const rows = new Map();
  for (const { branches, claims } of stacks.values()) {
    const claimed = [...claims.keys()].sort((a, b) => a - b);
    const ownerOf = (index) => {
      if (claims.has(index)) return claims.get(index);
      const below = claimed.filter((c) => c < index).pop();
      return claims.get(below ?? claimed[0]);
    };
    branches.forEach((b, index) => {
      const mine = claims.has(index);
      const state = b.pr?.state ?? (b.merged ? "MERGED" : null);
      if (!mine && (!b.number || (state !== "OPEN" && state !== "MERGED"))) return;
      const space = ownerOf(index);
      if (!rows.has(space)) rows.set(space, []);
      rows.get(space).push({
        branch: b.branch,
        number: b.number,
        pr: b.pr ?? null,
        current: mine,
        merged: state === "MERGED",
      });
    });
  }
  for (const [space, list] of rows) if (list.length < 2) rows.delete(space);
  return rows;
}
