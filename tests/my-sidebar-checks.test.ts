import { expect, test } from 'bun:test';
import { checksStatus, checksSummary, readCheckCounts } from '../home/dot_config/herdr-app/mods/my-sidebar/git/checks.js';

const open = (checkCounts: { state: string; count: number }[] | undefined, over: Record<string, unknown> = {}) => ({
  state: 'OPEN',
  checkCounts,
  ...over,
});

test('reads GitHub counts, dropping zeros and treating a pending commit status as running', () => {
  expect(
    readCheckCounts({
      checkRunCountsByState: [{ state: 'SUCCESS', count: 4 }, { state: 'QUEUED', count: 0 }],
      statusContextCountsByState: [{ state: 'PENDING', count: 1 }, { state: 'EXPECTED', count: 2 }],
    }),
  ).toEqual([{ state: 'SUCCESS', count: 4 }, { state: 'IN_PROGRESS', count: 1 }, { state: 'EXPECTED', count: 2 }]);
  expect(readCheckCounts(null)).toBeNull();
});

test('a running check wins, even over a failure GitHub already rolled up', () => {
  expect(checksSummary(open([{ state: 'IN_PROGRESS', count: 1 }, { state: 'CANCELLED', count: 6 }, { state: 'SUCCESS', count: 4 }]))).toMatchObject({
    state: 'running',
    text: 'Checks: 1 running, 6 cancelled, 4 passed',
  });
});

test('then failed, then queued, then passed', () => {
  expect(checksSummary(open([{ state: 'FAILURE', count: 1 }, { state: 'QUEUED', count: 2 }]))?.state).toBe('failed');
  // A cancelled run was usually replaced by a newer one: it fails nothing.
  expect(checksSummary(open([{ state: 'CANCELLED', count: 5 }, { state: 'SUCCESS', count: 8 }]))).toMatchObject({
    state: 'passed',
    text: 'Checks: 5 cancelled, 8 passed',
  });
  expect(checksSummary(open([{ state: 'QUEUED', count: 2 }, { state: 'SUCCESS', count: 3 }]))?.state).toBe('queued');
  expect(checksSummary(open([{ state: 'SUCCESS', count: 3 }, { state: 'SKIPPED', count: 2 }]))).toMatchObject({
    state: 'passed',
    text: 'Checks: 3 passed, 2 skipped',
  });
});

test('drafts show their checks too; closed and merged PRs and PRs without checks show none', () => {
  expect(checksSummary(open([{ state: 'SUCCESS', count: 1 }], { isDraft: true }))?.state).toBe('passed');
  expect(checksSummary(open([{ state: 'SUCCESS', count: 1 }], { state: 'MERGED' }))).toBeNull();
  expect(checksSummary(open([]))).toBeNull();
  expect(checksSummary(open([{ state: 'SKIPPED', count: 2 }]))?.state).toBe('passed');
});

test('without counts, GitHub rollup decides', () => {
  expect(checksSummary(open(undefined, { checks: 'PENDING' }))?.state).toBe('running');
  expect(checksSummary(open(undefined, { checks: 'FAILURE' }))?.state).toBe('failed');
  expect(checksSummary(open(undefined, { checks: null }))).toBeNull();
});

test('failed and pending for the PR colour and turn: counts when known, else the rollup', () => {
  expect(checksStatus(open([{ state: 'CANCELLED', count: 5 }, { state: 'SUCCESS', count: 8 }]))).toEqual({ failed: false, pending: false });
  expect(checksStatus(open([{ state: 'FAILURE', count: 1 }, { state: 'IN_PROGRESS', count: 1 }]))).toEqual({ failed: true, pending: true });
  expect(checksStatus(open(undefined, { checks: 'FAILURE' }))).toEqual({ failed: true, pending: false });
});

test('counts each state with any, in order, for the hover card', () => {
  expect(checksSummary(open([{ state: 'SUCCESS', count: 3 }, { state: 'IN_PROGRESS', count: 1 }]))?.counts).toEqual([
    { state: 'running', count: 1, word: 'running' },
    { state: 'passed', count: 3, word: 'passed' },
  ]);
});
