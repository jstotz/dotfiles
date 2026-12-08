import { expect, test } from 'bun:test';
import {
  annotate,
  checkoutFor,
  fillPrompt,
  readReviewResponse,
  REQUESTED_SEARCH,
  spaceName,
  toDo,
} from '../home/dot_config/herdr-app/mods/my-sidebar/git/reviews.js';

const node = (number: number, updatedAt: string, repo = 'Acme/App', reviews: { author: { login: string }; state: string }[] = []) => ({
  number,
  title: `PR ${number}`,
  url: `https://github.com/${repo}/pull/${number}`,
  headRefName: `branch-${number}`,
  updatedAt,
  author: { login: 'someone' },
  repository: { nameWithOwner: repo },
  latestReviews: { nodes: reviews },
});
const answer = (requested: unknown[], reviewed: unknown[] = []) => ({
  data: { viewer: { login: 'me' }, requested: { nodes: requested }, reviewed: { nodes: reviewed } },
});

test('reads requested PRs, then reviewed ones, each newest first', () => {
  const list = readReviewResponse(
    answer(
      [node(1, '2026-11-01T00:00:00Z'), node(2, '2026-11-02T00:00:00Z'), {}],
      [node(5, '2026-11-01T00:00:00Z', 'Acme/App', [{ author: { login: 'Me' }, state: 'APPROVED' }]), node(6, '2026-11-03T00:00:00Z')],
    ),
  );
  expect(list.map((r) => [r.section, r.number])).toEqual([
    ['requested', 2],
    ['requested', 1],
    ['reviewed', 6],
    ['reviewed', 5],
  ]);
  expect(list[0]).toMatchObject({ id: 'acme/app#2', kind: 'review', repository: 'Acme/App', branch: 'branch-2', author: 'someone', review: null });
  expect(list[3].review).toBe('APPROVED');
});

test('draft PRs that ask for my review are requested, marked as drafts', () => {
  expect(REQUESTED_SEARCH).not.toContain('draft:');
  const list = readReviewResponse(answer([{ ...node(1, 'b'), isDraft: true }, node(2, 'a')]));
  expect(list.map((r) => [r.section, r.number, r.draft])).toEqual([
    ['requested', 1, true],
    ['requested', 2, false],
  ]);
});

test('a PR asked again after my review is requested, not reviewed', () => {
  const list = readReviewResponse(answer([node(1, 'a')], [node(1, 'a'), node(2, 'b')]));
  expect(list.map((r) => [r.section, r.number])).toEqual([
    ['requested', 1],
    ['reviewed', 2],
  ]);
});

test("throws GitHub's error when there are no results", () => {
  expect(() => readReviewResponse({ errors: [{ message: 'Bad credentials' }] })).toThrow('Bad credentials');
  expect(() => readReviewResponse({})).toThrow();
});

const checkouts = [
  { folder: '/w/app/feature', machine: null, repositories: ['acme/app'], linked: true },
  { folder: '/srv/app', machine: 'vps', repositories: ['acme/app'], linked: false },
  { folder: '/code/app', machine: null, repositories: ['Acme/App'], linked: false },
  { folder: '/code/other', machine: null, repositories: ['acme/other'], linked: false },
];

test('makes worktrees from a local main checkout first', () => {
  expect(checkoutFor('ACME/app', checkouts)).toEqual({ folder: '/code/app', machine: null });
  expect(checkoutFor('acme/app', checkouts.slice(0, 2))).toEqual({ folder: '/w/app/feature', machine: null });
  expect(checkoutFor('acme/missing', checkouts)).toBeNull();
});

test('gives each PR its space, its job, or where to make its worktree', () => {
  const list = annotate(
    readReviewResponse(answer([node(1, 'a'), node(2, 'b'), node(3, 'c'), node(4, 'd', 'acme/missing')], [node(5, 'e')])),
    new Map([['acme/app#1', 'sp1']]),
    { 'acme/app#2': { state: 'running' } },
    checkouts,
  );
  const by = Object.fromEntries(list.map((r) => [r.number, r]));
  expect(by[1].space).toBe('sp1');
  expect(by[2].job).toEqual({ state: 'running' });
  expect(by[3]).toMatchObject({ space: null, job: null, checkout: { folder: '/code/app', machine: null } });
  expect(by[4].checkout).toBeNull();
  // To do: requested, no space, none being made. Reviewed ones never count.
  expect(toDo(list).map((r) => r.number)).toEqual([4, 3]);
});

test('names spaces after the whole PR title', () => {
  expect(spaceName({ number: 12, title: 'Fix it' })).toBe('#12 Fix it');
  expect(spaceName({ number: 12, title: 'x'.repeat(80) })).toBe(`#12 ${'x'.repeat(80)}`);
});

test('fills the prompt, leaving unknown placeholders alone', () => {
  expect(fillPrompt('Review {{repository}}#{{number}} at {{url}} {{nope}}\n', { repository: 'a/b', number: 3, url: 'u' })).toBe(
    'Review a/b#3 at u {{nope}}',
  );
});
