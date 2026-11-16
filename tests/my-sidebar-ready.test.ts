import { expect, test } from 'bun:test';
import { prDone, prsDone, warnings } from '../home/dot_config/herdr-app/mods/my-sidebar/git/ready.js';
import { format } from '../home/dot_local/lib/my-sidebar-ready/main';

const pr = (over: Record<string, unknown>) => ({ number: 7, state: 'OPEN', author: { login: 'someone' }, latestReviews: [], reviewRequests: [], ...over });
const review = (login: string, state: string, submittedAt = '2026-11-01T00:00:00Z') => ({ author: { login }, state, submittedAt });

test('a merged PR is done, whoever wrote it', () => {
  expect(prDone(pr({ state: 'MERGED', author: { login: 'me' } }), 'me')).toBe('Merged #7');
  expect(prDone(pr({ state: 'MERGED' }), null)).toBe('Merged #7');
});

test('a PR closed without merging is not done', () => {
  expect(prDone(pr({ state: 'CLOSED', latestReviews: [review('me', 'APPROVED')] }), 'me')).toBeNull();
});

test("someone else's PR is done once my latest review approves it", () => {
  expect(prDone(pr({ latestReviews: [review('Me', 'APPROVED')] }), 'me')).toBe('You approved #7');
  expect(prDone(pr({ latestReviews: [review('me', 'CHANGES_REQUESTED')] }), 'me')).toBeNull();
  expect(prDone(pr({ latestReviews: [review('other', 'APPROVED')] }), 'me')).toBeNull();
  expect(prDone(pr({ latestReviews: [review('me', 'APPROVED', '2026-11-01'), review('me', 'COMMENTED', '2026-11-02')] }), 'me')).toBeNull();
});

test('a new review request from the author undoes my approval', () => {
  expect(prDone(pr({ latestReviews: [review('me', 'APPROVED')], reviewRequests: [{ login: 'me' }] }), 'me')).toBeNull();
  expect(prDone(pr({ latestReviews: [review('me', 'APPROVED')], reviewRequests: [{ name: 'team' }] }), 'me')).toBe('You approved #7');
});

test('my own open PR, approved or not, is not done until merged', () => {
  expect(prDone(pr({ author: { login: 'me' }, latestReviews: [review('me', 'APPROVED')] }), 'me')).toBeNull();
});

test('a space is done only when all its PRs are', () => {
  const merged = pr({ state: 'MERGED', number: 1 });
  const approved = pr({ number: 2, latestReviews: [review('me', 'APPROVED')] });
  expect(prsDone([merged, approved], 'me')).toBe('Merged #1 · You approved #2');
  expect(prsDone([merged, pr({ number: 3 })], 'me')).toBeNull();
  expect(prsDone([], 'me')).toBeNull();
});

test('archiving warns about uncommitted changes and unpushed commits', () => {
  expect(warnings({ dirty: 0, ahead: 0 })).toEqual([]);
  expect(warnings({ dirty: 1, ahead: 3 })).toEqual(['1 uncommitted change', '3 unpushed commits']);
});

test('the list reads as one space per entry, with what archiving would lose', () => {
  const out = format({ updated: 'T', spaces: [{ space: 's', name: 'ca-core', folder: '/w/ca-core', machine: null, reason: 'Merged #1', warnings: ['1 uncommitted change'], prs: [] }] });
  expect(out).toContain('ca-core\tMerged #1  (would lose 1 uncommitted change)\n\t/w/ca-core');
  expect(format({ updated: 'T', spaces: [] })).toBe('No space is ready to archive (as of T).');
});
