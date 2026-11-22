import { expect, test } from 'bun:test';
import { prTurn, turnLabel, turnText } from '../home/dot_config/herdr-app/mods/my-sidebar/git/turn.js';

const pr = (over: Record<string, unknown>) => ({
  number: 7,
  state: 'OPEN',
  author: { login: 'me' },
  committedAt: '2026-11-02T00:00:00Z',
  latestReviews: [],
  reviewRequests: [],
  ...over,
});
const review = (login: string, state: string, submittedAt: string, __typename = 'User') => ({
  author: { login, __typename },
  state,
  submittedAt,
});
const BEFORE = '2026-11-01T00:00:00Z';
const AFTER = '2026-11-03T00:00:00Z';

test('closed and merged PRs wait on no one', () => {
  expect(prTurn(pr({ state: 'MERGED' }), 'me')).toBeNull();
  expect(prTurn(pr({ state: 'CLOSED' }), 'me')).toBeNull();
});

test('drafts, conflicts and failing checks are the author’s', () => {
  expect(prTurn(pr({ isDraft: true }), 'me')).toEqual({ on: ['me'], you: true, reason: 'Draft' });
  expect(prTurn(pr({ mergeStateStatus: 'DIRTY' }), 'me')?.reason).toBe('Resolve conflicts');
  expect(prTurn(pr({ checks: 'FAILURE', reviewRequests: [{ login: 'alice' }] }), 'me')?.on).toEqual(['me']);
});

test('a pending review request waits on the reviewer', () => {
  const turn = prTurn(pr({ reviewRequests: [{ login: 'alice' }, { name: 'core' }] }), 'me');
  expect(turn).toEqual({ on: ['alice', 'core'], you: false, reason: 'Review requested' });
  expect(prTurn(pr({ author: { login: 'bob' }, reviewRequests: [{ login: 'Me' }] }), 'me')?.you).toBe(true);
});

test('requested changes wait on the author until it pushes or replies, then on the reviewer', () => {
  const asked = pr({ latestReviews: [review('alice', 'CHANGES_REQUESTED', AFTER)] });
  expect(prTurn(asked, 'me')).toEqual({ on: ['me'], you: true, reason: 'Address changes requested by @alice' });
  const pushed = pr({ latestReviews: [review('alice', 'CHANGES_REQUESTED', BEFORE)] });
  expect(prTurn(pushed, 'me')).toEqual({ on: ['alice'], you: false, reason: 'Re-review after changes' });
  const replied = pr({ latestReviews: [review('alice', 'CHANGES_REQUESTED', AFTER), review('me', 'COMMENTED', '2026-11-04')] });
  expect(prTurn(replied, 'me')?.on).toEqual(['alice']);
});

test('new review comments wait on the author', () => {
  const turn = prTurn(pr({ author: { login: 'bob' }, latestReviews: [review('me', 'COMMENTED', AFTER)] }), 'me');
  expect(turn).toEqual({ on: ['bob'], you: false, reason: 'Reply to @me' });
  expect(prTurn(pr({ latestReviews: [review('alice', 'COMMENTED', BEFORE)], reviewDecision: 'REVIEW_REQUIRED' }), 'me')?.reason).toBe(
    'Request a review',
  );
});

test('bots’ reviews are ignored', () => {
  expect(prTurn(pr({ latestReviews: [review('coderabbitai', 'COMMENTED', AFTER, 'Bot')] }), 'me')).toBeNull();
});

test('an approved PR waits on its author to merge, once checks finish', () => {
  expect(prTurn(pr({ reviewDecision: 'APPROVED', checks: 'SUCCESS' }), 'me')?.reason).toBe('Merge');
  expect(prTurn(pr({ mergeStateStatus: 'CLEAN' }), 'me')?.reason).toBe('Merge');
  expect(prTurn(pr({ reviewDecision: 'APPROVED', checks: 'PENDING' }), 'me')).toEqual({ on: [], you: false, reason: 'Checks running' });
  expect(prTurn(pr({ reviewDecision: 'APPROVED', mergeStateStatus: 'BEHIND' }), 'me')?.reason).toBe('Update the branch');
});

test('text and label', () => {
  const turn = { on: ['alice', 'me'], you: true, reason: 'Review requested' };
  expect(turnText(turn, 'me')).toBe('Waiting on @alice, you · Review requested');
  expect(turnLabel(turn, 'me')).toBe('you');
  expect(turnLabel({ on: ['averyverylongname', 'b'], you: false, reason: '' }, 'me')).toBe('@averyverylo… +1');
  expect(turnText({ on: [], you: false, reason: 'Checks running' }, 'me')).toBe('Checks running');
  expect(turnLabel({ on: [], you: false, reason: 'Checks running' }, 'me')).toBe('');
});
