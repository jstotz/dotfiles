import { expect, test } from 'bun:test';
import { buildPRQuery, readPRResponse } from '../home/dot_config/herdr-app/mods/my-sidebar/git/pr-query.js';

const node = (over: Record<string, unknown>) => ({
  id: 'x', number: 1, state: 'OPEN', headRefName: 'feat', updatedAt: '2026-01-01',
  headRepository: { nameWithOwner: 'me/app' },
  latestReviews: { nodes: [] }, reviewRequests: { nodes: [{ requestedReviewer: { login: 'me' } }] },
  commits: { nodes: [{ commit: { statusCheckRollup: { state: 'FAILURE' } } }] },
  ...over,
});

test('asks each repository and request once, however many checkouts share it', () => {
  const targets = [
    { repositories: ['me/app'], branch: 'feat' },
    { repositories: ['me/app'], branch: 'feat' },
    { repository: 'me/app', number: 9 },
    { repositories: ['me/lib'], branch: 'we"ird' },
  ];
  const { query, paths } = buildPRQuery(targets);
  expect(paths).toEqual([[['r0', 'f0']], [['r0', 'f0']], [['r0', 'f1']], [['r1', 'f0']]]);
  expect(query.match(/repository\(/g)).toHaveLength(2);
  expect(query).toContain('headRefName: "we\\"ird"');
  expect(() => buildPRQuery([{ repository: 'a/b"){x}', number: 1 }])).toThrow();
});

test('reads PRs into the gh --json shape, dropping forks and older PRs', () => {
  const targets = [{ repositories: ['me/app'], branch: 'feat' }, { repository: 'me/app', number: 9 }];
  const { paths } = buildPRQuery(targets);
  const response = {
    data: {
      viewer: { login: 'me' },
      r0: {
        f0: { nodes: [
          node({ id: 'a', state: 'MERGED', updatedAt: '2026-02-01' }),
          node({ id: 'b' }),
          node({ id: 'c', headRepository: { nameWithOwner: 'other/app' } }),
        ] },
        f1: node({ id: 'd', number: 9 }),
      },
    },
  };
  const [head, bound] = readPRResponse(response, targets, paths);
  expect(head.prs.map((pr: any) => pr.id)).toEqual(['b']);
  expect(head.prs[0]).toMatchObject({ repository: 'me/app', checks: 'FAILURE', latestReviews: [], reviewRequests: [{ login: 'me' }] });
  expect(bound.prs.map((pr: any) => pr.number)).toEqual([9]);
});

test('a missing repository or PR fails only the checkouts that asked for it', () => {
  const targets = [{ repositories: ['me/gone'], branch: 'feat' }, { repository: 'me/app', number: 9 }, { repositories: ['me/app'], branch: 'x' }];
  const { paths } = buildPRQuery(targets);
  const response = {
    data: { r0: null, r1: { f0: null, f1: { nodes: [] } } },
    errors: [{ path: ['r0'], message: 'no repo' }, { path: ['r1', 'f0'], message: 'no PR' }],
  };
  expect(readPRResponse(response, targets, paths)).toEqual([{ error: 'no repo' }, { error: 'no PR' }, { prs: [] }]);
  expect(() => readPRResponse({ errors: [{ type: 'RATE_LIMITED', message: 'API rate limit exceeded' }] }, targets, paths)).toThrow('rate limit');
});
