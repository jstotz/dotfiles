import { expect, test } from 'bun:test';
import { issueBranch, issueSpaces, parseIssueRef, readIssueResponse } from '../home/dot_config/herdr-app/mods/my-sidebar/git/issues.js';
import { checkoutRepository, parseIssueRef as cliParse } from '../home/dot_local/lib/my-sidebar-issues/main';

const node = (number: number, updatedAt: string, title = `Issue ${number}`) => ({
  number,
  title,
  url: `https://github.com/Acme/App/issues/${number}`,
  updatedAt,
  author: { login: 'someone' },
  repository: { nameWithOwner: 'Acme/App' },
  labels: { nodes: [{ name: 'bug' }] },
  closedByPullRequestsReferences: { nodes: [{ number: 40 }] },
});

test('reads assigned issues newest first, each with the branch Start makes', () => {
  const list = readIssueResponse({
    data: { viewer: { login: 'JStotz' }, assigned: { nodes: [node(1, 'a', 'Fix: the thing!'), node(2, 'b'), {}] } },
  });
  expect(list.map((r) => r.number)).toEqual([2, 1]);
  expect(list[1]).toMatchObject({
    id: 'acme/app#1',
    kind: 'issue',
    section: 'assigned',
    labels: ['bug'],
    prs: [40],
    branch: 'jstotz-1-fix-the-thing',
  });
  expect(() => readIssueResponse({ errors: [{ message: 'Bad credentials' }] })).toThrow('Bad credentials');
});

test('branch names keep the slug short and never end in a dash', () => {
  const branch = issueBranch('me', { number: 1113, title: 'Deactivate connected integrations on disconnect instead of deleting them' });
  expect(branch).toBe('me-1113-deactivate-connected-integrations-on');
  expect(issueBranch(null, { number: 5, title: '!!!' })).toBe('5');
});

test('reads issue refs in every form, the same in the mod and the CLI', () => {
  for (const parse of [parseIssueRef, cliParse]) {
    expect(parse('12', 'a/b')).toBe('a/b#12');
    expect(parse('#12', 'a/b')).toBe('a/b#12');
    expect(parse('c/d#3', 'a/b')).toBe('c/d#3');
    expect(parse('https://github.com/c/d/issues/3#issuecomment-1', null)).toBe('c/d#3');
    expect(parse('12', null)).toBeNull();
    expect(parse('https://github.com/c/d/pull/3', 'a/b')).toBeNull();
    expect(parse('fix it', 'a/b')).toBeNull();
  }
});

test("a space has many issues; an issue's space prefers a worktree", () => {
  const { spaceOf, bySpace } = issueSpaces([
    { space: 'main', linked: false, issues: ['Acme/App#1', 'Acme/App#2'] },
    { space: 'wt', linked: true, issues: ['acme/app#2', 'Acme/App#3', 'Acme/App#3'] },
  ]);
  expect(bySpace).toEqual({ main: ['Acme/App#1', 'Acme/App#2'], wt: ['acme/app#2', 'Acme/App#3'] });
  expect(Object.fromEntries(spaceOf)).toEqual({ 'acme/app#1': 'main', 'acme/app#2': 'wt', 'acme/app#3': 'wt' });
});

test("the CLI takes a bare number in origin's repository", () => {
  const remotes = 'remote.fork.url git@github.com:me/app.git\nremote.origin.url https://github.com/acme/app.git\n';
  expect(checkoutRepository(remotes)).toBe('acme/app');
  expect(checkoutRepository('remote.fork.url git@github.com:me/app.git')).toBe('me/app');
  expect(checkoutRepository('remote.origin.url https://gitlab.com/x/y')).toBeNull();
});

test('finds a space by ID or name, and lists spaces with their issues', async () => {
  const { findSpace, formatSpaces } = await import('../home/dot_local/lib/my-sidebar-issues/main');
  const space = (id: string, name: string) => ({ space: id, name, folder: `/w/${id}`, machine: null, branch: 'b', linked: [] as string[], closed: [] as { ref: string; pr: number }[] });
  const spaces = [space('sp1', 'Fix login'), space('sp2', 'dup'), space('sp3', 'Dup')];
  expect(findSpace(spaces, 'sp2').space).toBe('sp2');
  expect(findSpace(spaces, 'fix LOGIN').space).toBe('sp1');
  expect(() => findSpace(spaces, 'dup')).toThrow('several spaces');
  expect(() => findSpace(spaces, 'nope')).toThrow('no space "nope"');
  const listed = formatSpaces([{ ...spaces[0], linked: ['a/b#1'], closed: [{ ref: 'A/B#1', pr: 5 }, { ref: 'a/b#2', pr: 5 }] }]);
  expect(listed).toBe('Fix login\tsp1\n\t/w/sp1 (b)\n\tissues: a/b#1, a/b#2 (closed by PR #5)');
});
