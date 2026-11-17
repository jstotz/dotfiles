import { expect, test } from 'bun:test';
import {
  BUSY_STALE_MS,
  TASK_POLL_MS,
  composeQuery,
  dueTopics,
  keepIssues,
  rateLimited,
  sending,
} from '../home/dot_config/herdr-app/mods/my-sidebar/git/github-batch.js';
import { buildPRFields, readPRResponse } from '../home/dot_config/herdr-app/mods/my-sidebar/git/pr-query.js';
import { REVIEW_FIELDS, readReviewResponse } from '../home/dot_config/herdr-app/mods/my-sidebar/git/reviews.js';
import { ISSUE_FIELDS, readIssueResponse } from '../home/dot_config/herdr-app/mods/my-sidebar/git/issues.js';
import { buildIssueFields, readIssues } from '../home/dot_config/herdr-app/mods/my-sidebar/git/issue-details.js';

const now = 1_000_000_000;
const off = { enabled: false, at: 0 };

test('nothing is due while the rate limit is spent', () => {
  expect(
    dueTopics({ now, pausedUntil: now + 1, prsQueued: 3, reviews: { enabled: true, force: true }, assigned: off }),
  ).toEqual([]);
});

test('queued PRs, stale or forced searches and newly wanted issues are due, in query order', () => {
  expect(
    dueTopics({
      now,
      prsQueued: 1,
      reviews: { enabled: true, at: now - TASK_POLL_MS },
      assigned: { enabled: true, at: now - 1, force: true },
      issues: { refs: ['a/b#1'], wantAt: now, served: now - 1 },
    }),
  ).toEqual(['prs', 'reviews', 'assigned', 'issues']);
});

test('fresh, disabled and already-served asks are not due', () => {
  expect(
    dueTopics({
      now,
      prsQueued: 0,
      reviews: { enabled: true, at: now - 1000 },
      assigned: { enabled: false, at: 0, force: true },
      issues: { refs: ['a/b#1'], wantAt: now - 5, served: now - 5 },
    }),
  ).toEqual([]);
  expect(dueTopics({ now, reviews: off, assigned: off, issues: { refs: [], wantAt: now, served: 0 } })).toEqual([]);
});

test('a send holds the coordinator until it finishes or goes stale', () => {
  expect(sending(0, now)).toBe(false);
  expect(sending(now - 1000, now)).toBe(true);
  expect(sending(now - BUSY_STALE_MS, now)).toBe(false);
});

test('recognizes rate limits in gh errors and GraphQL answers', () => {
  expect(rateLimited('API rate limit exceeded for user')).toBe(true);
  expect(rateLimited('HTTP 401: Bad credentials')).toBe(false);
  expect(rateLimited({ errors: [{ type: 'RATE_LIMITED', message: 'x' }] })).toBe(true);
  expect(rateLimited({ errors: [{ message: 'Could not resolve' }] })).toBe(false);
  expect(rateLimited({ data: {} })).toBe(false);
});

test('keeps only the issues some space still shows, whatever the case', () => {
  const data = { 'Acme/App#1': { n: 1 }, 'acme/app#2': { n: 2 } };
  expect(keepIssues(data, ['acme/app#1'])).toEqual({ 'Acme/App#1': { n: 1 } });
});

test('one batched query carries every ask once, and each reader finds its part of the answer', () => {
  const targets = [{ repository: 'me/app', number: 9 }];
  const prs = buildPRFields(targets);
  const issues = buildIssueFields(['me/app#4']);
  const query = composeQuery([
    prs,
    { fields: REVIEW_FIELDS },
    { fields: ISSUE_FIELDS },
    issues,
    { fields: '', fragments: prs.fragments },
  ]);
  expect(query.match(/viewer \{ login \}/g)).toHaveLength(1);
  expect(query.match(/fragment PR on PullRequest/g)).toHaveLength(1);
  expect(query.match(/fragment Issue on Issue/g)).toHaveLength(1);
  for (const alias of ['r0:', 'requested:', 'reviewed:', 'assigned:', 'i0:']) expect(query).toContain(alias);

  const pr = { id: 'p', number: 9, state: 'OPEN', headRefName: 'feat', updatedAt: '2026-01-01' };
  const search = { nodes: [] };
  const issue = { number: 4, title: 'Bug', body: '', labels: { nodes: [] }, comments: { totalCount: 0, nodes: [] } };
  const response = {
    data: {
      viewer: { login: 'me' },
      r0: { f0: pr },
      requested: search,
      reviewed: search,
      assigned: search,
      i0: { issue },
    },
    // One part failing (an issue that isn't there) leaves the others readable.
    errors: [{ path: ['i1'], message: 'Could not resolve to an Issue' }],
  };
  expect(readPRResponse(response, targets, prs.paths)[0].prs[0].number).toBe(9);
  expect(readReviewResponse(response)).toEqual([]);
  expect(readIssueResponse(response)).toEqual([]);
  expect(readIssues(response, ['me/app#4'])['me/app#4'].title).toBe('Bug');
});
