import { expect, test } from 'bun:test';
import { parseTaskRef, readTask, taskQuery } from '../home/dot_config/herdr-app/mods/my-sidebar/git/tasks.js';
import { describe, format } from '../home/dot_local/lib/my-sidebar-tasks/main';

test('reads PR and issue links, and owner/repo#N', () => {
  expect(parseTaskRef('https://github.com/acme/app/pull/12/files')).toEqual({ repository: 'acme/app', number: 12 });
  expect(parseTaskRef('https://github.com/acme/app/issues/7#issuecomment-1')).toEqual({ repository: 'acme/app', number: 7 });
  expect(parseTaskRef(' acme/app#3 ')).toEqual({ repository: 'acme/app', number: 3 });
  expect(parseTaskRef('#3')).toBeNull();
  expect(parseTaskRef('https://github.com/acme/app')).toBeNull();
  expect(taskQuery({ repository: 'acme/app', number: 3 })).toContain('issueOrPullRequest(number: 3)');
});

test('turns the answer into a review or an issue task, whatever the link said', () => {
  const ref = { repository: 'acme/app', number: 3 };
  const base = { number: 3, title: 'Fix it', url: 'u', updatedAt: 'x', author: { login: 'a' }, repository: { nameWithOwner: 'Acme/App' } };
  const pr = readTask({ data: { viewer: { login: 'me' }, repository: { issueOrPullRequest: { __typename: 'PullRequest', headRefName: 'fix', ...base } } } }, ref);
  expect(pr).toMatchObject({ id: 'acme/app#3', kind: 'review', branch: 'fix' });
  const issue = readTask({ data: { viewer: { login: 'me' }, repository: { issueOrPullRequest: { __typename: 'Issue', ...base } } } }, ref);
  expect(issue).toMatchObject({ id: 'acme/app#3', kind: 'issue', branch: 'me-3-fix-it' });
  expect(() => readTask({ data: { repository: { issueOrPullRequest: null } } }, ref)).toThrow('No PR or issue acme/app#3');
});

test('lists tasks with their spaces, and says how each start went', () => {
  const task = { id: 'a/b#1', kind: 'review', section: 'requested', repository: 'a/b', number: 1, title: 'T', url: 'u', author: 'x', review: null, space: null, spaceName: null, starting: false, startable: true } as const;
  const text = format({ updated: 'now', error: null, tasks: [task, { ...task, section: 'assigned', kind: 'issue', space: 'sp1', spaceName: '#1 T' }] });
  expect(text).toContain('Review requested\ta/b#1 T (by x)\n\tno space\tu');
  expect(text).toContain('Assigned issue\ta/b#1 T\n\tspace sp1 "#1 T"');
  expect(describe({ state: 'made', link: 'a/b#1', title: 'T', space: 'sp1', name: '#1 T' })).toBe('Started a/b#1 (T): space sp1 "#1 T"');
  expect(describe({ state: 'failed', link: 'x', error: 'nope' })).toBe("Couldn't start x: nope");
});
