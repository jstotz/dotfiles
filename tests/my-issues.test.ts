import { expect, test } from 'bun:test';
import { ago } from '../home/dot_config/herdr-app/mods/my-issues/github.js';
import { buildIssueQuery, readIssues } from '../home/dot_config/herdr-app/mods/my-sidebar/git/issue-details.js';

test('asks for every issue in one query, skipping bad refs', () => {
  const query = buildIssueQuery(['acme/app#1', 'nonsense', 'acme/other#2']);
  expect(query).toContain('i0: repository(owner: "acme", name: "app") { issue(number: 1)');
  expect(query).toContain('i2: repository(owner: "acme", name: "other") { issue(number: 2)');
  expect(query).not.toContain('i1:');
});

test('reads each issue, or why GitHub had none', () => {
  const refs = ['acme/app#1', 'acme/app#9', 'bad'];
  const out = readIssues(
    {
      data: {
        i0: {
          issue: {
            number: 1,
            title: 'T',
            author: null,
            labels: { nodes: [{ name: 'bug', color: 'ff0000' }] },
            assignees: { nodes: [{ login: 'me' }] },
            milestone: null,
            closedByPullRequestsReferences: { nodes: [{ number: 4 }] },
            comments: { totalCount: 40, nodes: [{ id: 'c', author: { login: 'x' }, body: 'hi' }] },
          },
        },
        i1: { issue: null },
      },
      errors: [{ path: ['i1', 'issue'], message: 'Could not resolve' }],
    },
    refs,
  );
  expect(out['acme/app#1']).toMatchObject({
    repository: 'acme/app',
    author: 'ghost',
    assignees: ['me'],
    prs: [{ number: 4 }],
    commentCount: 40,
    comments: [{ author: 'x', body: 'hi' }],
  });
  expect(out['acme/app#9']).toEqual({ error: 'Could not resolve' });
  expect(out.bad.error).toContain('Not an issue');
  expect(() => readIssues({ errors: [{ message: 'Bad credentials' }] }, refs)).toThrow('Bad credentials');
});

test('says how long ago', () => {
  const now = Date.parse('2026-11-16T12:00:00Z');
  expect(ago('2026-11-16T11:59:30Z', now)).toBe('just now');
  expect(ago('2026-11-16T09:00:00Z', now)).toBe('3h ago');
  expect(ago('2026-11-13T12:00:00Z', now)).toBe('3d ago');
  expect(ago('2026-09-17T12:00:00Z', now)).toBe('Sep 17');
  expect(ago('2025-09-17T12:00:00Z', now)).toBe('Sep 17, 2025');
});
