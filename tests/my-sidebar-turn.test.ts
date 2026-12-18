import { expect, test } from 'bun:test';
import { prTurns, turnLabel, turnText } from '../home/dot_config/herdr-app/mods/my-sidebar/git/turn.js';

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

const you = (on: string[], reason: string) => ({ on, you: on.includes('me'), reason });

test('closed and merged PRs wait on no one', () => {
  expect(prTurns(pr({ state: 'MERGED' }), 'me')).toEqual([]);
  expect(prTurns(pr({ state: 'CLOSED' }), 'me')).toEqual([]);
});

test('drafts, conflicts and failing checks are the author’s', () => {
  expect(prTurns(pr({ isDraft: true }), 'me')).toEqual([you(['me'], 'Draft')]);
  expect(prTurns(pr({ mergeStateStatus: 'DIRTY' }), 'me')[0].reason).toBe('Resolve conflicts');
  expect(prTurns(pr({ checks: 'FAILURE' }), 'me')).toEqual([you(['me'], 'Fix failing checks')]);
});

test('a review request still waits on the reviewer while the author owes a fix', () => {
  const failing = pr({ author: { login: 'tommy' }, checks: 'FAILURE', reviewRequests: [{ login: 'me' }] });
  expect(prTurns(failing, 'me')).toEqual([you(['tommy'], 'Fix failing checks'), you(['me'], 'Review requested')]);
  const draft = pr({ author: { login: 'tommy' }, isDraft: true, reviewRequests: [{ login: 'alice' }] });
  expect(prTurns(draft, 'me')).toEqual([you(['tommy'], 'Draft'), you(['alice'], 'Review requested')]);
});

test('a pending review request waits on the reviewer', () => {
  expect(prTurns(pr({ reviewRequests: [{ login: 'alice' }, { name: 'core' }] }), 'me')).toEqual([
    you(['alice', 'core'], 'Review requested'),
  ]);
  expect(prTurns(pr({ author: { login: 'bob' }, reviewRequests: [{ login: 'Me' }] }), 'me')[0].you).toBe(true);
});

test('requested changes wait on the author until it asks the reviewer again', () => {
  const asked = pr({ latestReviews: [review('alice', 'CHANGES_REQUESTED', AFTER)] });
  expect(prTurns(asked, 'me')).toEqual([you(['me'], 'Address changes requested by @alice')]);
  const pushed = pr({ latestReviews: [review('alice', 'CHANGES_REQUESTED', BEFORE)] });
  expect(prTurns(pushed, 'me')).toEqual([you(['me'], 'Re-request review from @alice')]);
  const replied = pr({ latestReviews: [review('alice', 'CHANGES_REQUESTED', AFTER), review('me', 'COMMENTED', '2026-11-04')] });
  expect(prTurns(replied, 'me')).toEqual([you(['me'], 'Re-request review from @alice')]);
  const reasked = pr({ latestReviews: [review('alice', 'CHANGES_REQUESTED', BEFORE)], reviewRequests: [{ login: 'alice' }] });
  expect(prTurns(reasked, 'me')).toEqual([you(['alice'], 'Review requested')]);
});

test('a push after my requested changes leaves the turn with the author, not me', () => {
  const theirs = pr({
    author: { login: 'tommy' },
    latestReviews: [review('me', 'CHANGES_REQUESTED', BEFORE)],
    reviewRequests: [{ login: 'erik' }],
    reviewDecision: 'CHANGES_REQUESTED',
  });
  expect(prTurns(theirs, 'me')).toEqual([you(['tommy'], 'Re-request review from @me'), you(['erik'], 'Review requested')]);
});

test('new review comments wait on the author, alongside any review still owed', () => {
  const turns = prTurns(pr({ author: { login: 'bob' }, latestReviews: [review('me', 'COMMENTED', AFTER)] }), 'me');
  expect(turns).toEqual([you(['bob'], 'Reply to @me')]);
  const both = pr({ latestReviews: [review('alice', 'COMMENTED', AFTER)], reviewRequests: [{ login: 'carol' }] });
  expect(prTurns(both, 'me')).toEqual([you(['me'], 'Reply to @alice'), you(['carol'], 'Review requested')]);
  expect(prTurns(pr({ latestReviews: [review('alice', 'COMMENTED', BEFORE)], reviewDecision: 'REVIEW_REQUIRED' }), 'me')[0].reason).toBe(
    'Request a review',
  );
});

test('bots’ reviews are ignored', () => {
  expect(prTurns(pr({ latestReviews: [review('coderabbitai', 'COMMENTED', AFTER, 'Bot')] }), 'me')).toEqual([]);
});

test('an approved PR waits on its author to merge, once checks finish', () => {
  expect(prTurns(pr({ reviewDecision: 'APPROVED', checks: 'SUCCESS' }), 'me')[0].reason).toBe('Merge');
  expect(prTurns(pr({ mergeStateStatus: 'CLEAN' }), 'me')[0].reason).toBe('Merge');
  expect(prTurns(pr({ reviewDecision: 'APPROVED', checks: 'PENDING' }), 'me')).toEqual([you([], 'Checks running')]);
  expect(prTurns(pr({ reviewDecision: 'APPROVED', mergeStateStatus: 'BEHIND' }), 'me')[0].reason).toBe('Update the branch');
});

test('text and label', () => {
  const turns = [you(['tommy'], 'Fix failing checks'), you(['alice', 'me'], 'Review requested')];
  expect(turnText(turns, 'me')).toBe('Waiting on @alice, you · Review requested\nWaiting on @tommy · Fix failing checks');
  expect(turnLabel(turns, 'me')).toBe('you');
  expect(turnLabel([you(['tommy'], 'Draft'), you(['alice'], 'Review requested')], 'me')).toBe('@tommy');
  expect(turnLabel([you(['averyverylongname', 'b'], '')], 'me')).toBe('@averyverylo… +1');
  expect(turnText([you([], 'Checks running')], 'me')).toBe('Checks running');
  expect(turnLabel([you([], 'Checks running')], 'me')).toBe('');
  expect(turnText([], 'me')).toBe('');
});

test('a PR in the merge queue waits on the queue, not its author', () => {
  const queued = pr({ reviewDecision: 'APPROVED', mergeStateStatus: 'CLEAN', mergeQueueEntry: { state: 'QUEUED', position: 2 } });
  expect(prTurns(queued, 'me')).toEqual([{ on: [], you: false, reason: 'In merge queue' }]);
  // A queue entry that can't merge is about to be dropped: the author's again.
  const failing = pr({ checks: 'FAILURE', mergeQueueEntry: { state: 'UNMERGEABLE' } });
  expect(prTurns(failing, 'me')[0].reason).toBe('Fix failing checks');
});

test('auto-merge waits on GitHub unless something still blocks it', () => {
  const auto = { autoMergeRequest: { enabledAt: AFTER } };
  expect(prTurns(pr({ ...auto, checks: 'PENDING' }), 'me')).toEqual([{ on: [], you: false, reason: 'Auto-merge enabled' }]);
  expect(prTurns(pr({ ...auto, checks: 'FAILURE' }), 'me')[0].reason).toBe('Fix failing checks');
  expect(prTurns(pr({ ...auto, mergeStateStatus: 'BEHIND' }), 'me')[0].reason).toBe('Update the branch');
});
