import { expect, test } from 'bun:test';
import { findStack, stackRows } from '../home/dot_config/herdr-app/mods/my-sidebar/git/stacks.js';

const file = JSON.stringify({
  schemaVersion: 1,
  repository: 'github.com:acme/app',
  stacks: [
    { id: '1', number: 10, branches: [{ branch: 'other-a', pullRequest: { number: 8 } }] },
    {
      id: '2',
      number: 20,
      branches: [
        { branch: 'a', pullRequest: { number: 17 } },
        { branch: 'b', pullRequest: { number: 12 } },
        { branch: 'c', pullRequest: { number: 13 } },
        { branch: 'd' },
      ],
    },
  ],
});

test('finds the stack holding a branch, bottom first', () => {
  expect(findStack(file, 'c')).toEqual({
    id: '2',
    repository: 'acme/app',
    branches: [
      { branch: 'a', number: 17 },
      { branch: 'b', number: 12 },
      { branch: 'c', number: 13 },
      { branch: 'd', number: null },
    ],
  });
});

test('no stack for an unstacked branch, a bad file or a non-GitHub repository', () => {
  expect(findStack(file, 'main')).toBeNull();
  expect(findStack('not json', 'a')).toBeNull();
  expect(findStack(JSON.stringify({ repository: 'gitlab.com:x/y', stacks: [] }), 'a')).toBeNull();
});

const pr = (number: number, state = 'OPEN') => ({ number, state });
const stack = (states: Record<string, string> = {}) => ({
  id: '2',
  repository: 'acme/app',
  branches: [
    { branch: 'a', number: 17, pr: pr(17, states.a) },
    { branch: 'b', number: 12, pr: pr(12, states.b) },
    { branch: 'c', number: 13, pr: pr(13, states.c) },
    { branch: 'd', number: 14, pr: pr(14, states.d) },
  ],
});
const on = (space: string, branch: string, s = stack()) => ({ space, machine: null, branch, stack: s });
const shown = (rows: Map<string, any[]>) =>
  Object.fromEntries([...rows].map(([space, list]) => [space, list.map((r) => (r.current ? `*${r.branch}` : r.branch))]));

test('one space anywhere in a stack shows the whole stack in stack order, marking its checkout', () => {
  expect(shown(stackRows([on('s1', 'c')]))).toEqual({ s1: ['a', 'b', '*c', 'd'] });
});

test('a stack whose every PR has a space shows nothing extra', () => {
  expect(shown(stackRows([on('s1', 'a'), on('s2', 'b'), on('s3', 'c'), on('s4', 'd')]))).toEqual({});
});

test('unclaimed PRs go to the nearest claimed layer below, else the lowest claimed', () => {
  expect(shown(stackRows([on('s1', 'b'), on('s2', 'd')]))).toEqual({ s1: ['a', '*b', 'c'] });
});

test('merged or closed layers no space is on drop out', () => {
  expect(shown(stackRows([on('s1', 'c', stack({ a: 'MERGED', d: 'CLOSED' }))]))).toEqual({ s1: ['b', '*c'] });
});

test('the checked-out layer shows whatever its state, and an unknown PR shows only when claimed', () => {
  const s = stack({ c: 'MERGED' });
  s.branches[0].pr = null as any;
  expect(shown(stackRows([on('s1', 'c', s)]))).toEqual({ s1: ['b', '*c', 'd'] });
});

test('two spaces on one branch: the first claims it; other machines are other stacks', () => {
  expect(shown(stackRows([on('s1', 'b'), on('s2', 'b')]))).toEqual({ s1: ['a', '*b', 'c', 'd'] });
  const remote = { ...on('s2', 'a'), machine: 'vps' };
  expect(shown(stackRows([on('s1', 'b'), remote]))).toEqual({ s1: ['a', '*b', 'c', 'd'], s2: ['*a', 'b', 'c', 'd'] });
});

test('spaces without a stack, or off it, are ignored', () => {
  expect(shown(stackRows([{ space: 's1', machine: null, branch: 'x', stack: null }, on('s2', 'zzz')]))).toEqual({});
});
