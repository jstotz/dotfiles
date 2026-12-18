import { expect, mock, test } from 'bun:test';

// pr-status.js imports Herdr's runtime; prAppearance itself needs none of it.
const unused = () => {};
mock.module('herdr', () => Object.fromEntries(
  ['exec', 'shared', 'setShared', 'spaces', 'panes', 'run', 'hc', 'notify', 'appHome', 'checking', 'readTextFile', 'writeTextFile', 'watchFolder']
    .map((name) => [name, unused]),
));
const { prAppearance } = await import('../home/dot_config/herdr-app/mods/my-sidebar/git/pr-status.js');

const colors = { ansi1: 'red', ansi2: 'green', ansi3: 'yellow', ansi5: 'purple', dim: 'dim', is_dark: true };
const open = (over: Record<string, unknown>) => ({ state: 'OPEN', mergeStateStatus: 'CLEAN', reviewDecision: 'APPROVED', ...over });

test('a queued PR is green with the merge-queue icon and its place in line', () => {
  // Queued waits on no one: green, its marker spinning (pr-mark.js).
  expect(prAppearance(open({ mergeQueueEntry: { state: 'QUEUED', position: 3 } }), colors)).toEqual({
    icon: 'merge-queue', color: 'green', label: 'Queued to merge (#3)',
  });
  expect(prAppearance(open({ mergeQueueEntry: { state: 'UNMERGEABLE' } }), colors)).toMatchObject({
    icon: 'merge-queue', color: 'green', label: 'Failing in merge queue',
  });
});

test('red waits on me, yellow on someone else, whatever is wrong with it; drafts stay grey', () => {
  const mine = { author: { login: 'me' } };
  // My PR with failing checks or conflicts: my move, so red.
  expect(prAppearance(open({ ...mine, checks: 'FAILURE' }), colors, 'me')).toMatchObject({ color: 'red', label: 'Checks failed' });
  expect(prAppearance(open({ ...mine, mergeStateStatus: 'DIRTY' }), colors, 'me')).toMatchObject({ color: 'red', label: 'Conflicts' });
  // Someone else's with failing checks: their move, so yellow.
  expect(prAppearance(open({ author: { login: 'alice' }, checks: 'FAILURE' }), colors, 'me')).toMatchObject({ color: 'yellow', label: 'Checks failed' });
  // My review requested: red though nothing is wrong with it.
  const review = open({ author: { login: 'alice' }, reviewDecision: 'REVIEW_REQUIRED', mergeStateStatus: 'BLOCKED', reviewRequests: [{ login: 'me' }] });
  expect(prAppearance(review, colors, 'me').color).toBe('red');
  expect(prAppearance(review, colors, 'bob').color).toBe('yellow');
  // Someone else's waiting on GitHub alone (checks running, queued): no one's move, so grey.
  expect(prAppearance(open({ author: { login: 'alice' }, mergeStateStatus: 'BLOCKED', reviewDecision: 'APPROVED', checks: 'PENDING' }), colors, 'me').color).toBe('dim');
  expect(prAppearance(open({ author: { login: 'alice' }, mergeQueueEntry: { state: 'QUEUED' } }), colors, 'me').color).toBe('dim');
  expect(prAppearance(open({ ...mine, isDraft: true, checks: 'FAILURE' }), colors, 'me').color).toBe('dim');
  // Not knowing who I am: nothing is red.
  expect(prAppearance(open({ ...mine, checks: 'FAILURE' }), colors).color).toBe('green');
});

test('merged beats a leftover queue entry; no entry is the usual open state', () => {
  expect(prAppearance(open({ state: 'MERGED', mergeQueueEntry: { state: 'MERGEABLE' } }), colors).icon).toBe('merged');
  expect(prAppearance(open({}), colors)).toMatchObject({ icon: 'pull-request', label: 'Ready to merge' });
});

test('auto-merge shows like the queue, unless conflicts or failing checks block it', () => {
  const auto = { autoMergeRequest: { enabledAt: '2026-12-18' }, mergeStateStatus: 'BLOCKED', checks: 'PENDING' };
  expect(prAppearance(open(auto), colors)).toEqual({ icon: 'merge-queue', color: 'green', label: 'Auto-merge enabled' });
  expect(prAppearance(open({ ...auto, checks: 'FAILURE' }), colors).label).toBe('Checks failed');
  expect(prAppearance(open({ ...auto, mergeStateStatus: 'DIRTY' }), colors).label).toBe('Conflicts');
  expect(prAppearance(open({ ...auto, mergeQueueEntry: { state: 'QUEUED', position: 1 } }), colors).label).toBe('Queued to merge (#1)');
});

test('ready to merge is green, not red; someone else\'s PR that is no one\'s move is grey', () => {
  const mine = { author: { login: 'me' } };
  // My approved, mergeable PR: all that's left is merging.
  expect(prAppearance(open({ ...mine }), colors, 'me')).toMatchObject({ color: 'green', label: 'Ready to merge' });
  // Someone else's, with no one owing a move.
  const idle = open({ author: { login: 'alice' }, mergeStateStatus: 'BLOCKED', reviewDecision: null, checks: 'PENDING' });
  expect(prAppearance(idle, colors, 'me').color).toBe('dim');
  // Mine with no one owing a move stays green.
  expect(prAppearance({ ...idle, author: { login: 'me' } }, colors, 'me').color).toBe('green');
});
