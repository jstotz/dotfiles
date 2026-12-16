import { expect, test } from 'bun:test';
import { assign, closedPin, nest, parse, parseFile, prune, remove, rename, resolveSpace, setPinned, within } from '../home/dot_local/lib/herdr-space-group/main';

const fresh = () => parse(JSON.stringify({ groups: [
  { name: 'customer-agent', spaces: ['a', 'b'], pinned: ['b'] },
  { name: 'reviews', spaces: ['c'], pinned: [] },
] }));

test('moving a space leaves its old group and its pin behind', () => {
  const groups = fresh();
  assign(groups, 'b', 'reviews');
  expect(groups[0]).toEqual({ name: 'customer-agent', spaces: ['a'], pinned: [] });
  expect(groups[1].spaces).toEqual(['c', 'b']);
});

test('moving to a new name makes the group; New means no group', () => {
  const groups = fresh();
  assign(groups, 'a', 'explorations');
  expect(groups.map((g) => g.name)).toEqual(['customer-agent', 'reviews', 'explorations']);
  assign(groups, 'a', 'New');
  expect(groups.some((g) => g.spaces.includes('a'))).toBe(false);
});

test('pins keep pin order; an ungrouped space pins in New', () => {
  const groups = fresh();
  const loose: string[] = [];
  setPinned(groups, 'a', true, loose);
  expect(groups[0].pinned).toEqual(['b', 'a']);
  setPinned(groups, 'home', true, loose);
  setPinned(groups, 'dotfiles', true, loose);
  expect(loose).toEqual(['home', 'dotfiles']);
  setPinned(groups, 'home', false, loose);
  expect(loose).toEqual(['dotfiles']);
});

test('moving a space into a group leaves its New pin behind', () => {
  const groups = fresh();
  const loose = ['home'];
  assign(groups, 'home', 'reviews', loose);
  expect(loose).toEqual([]);
  expect(groups[1].spaces).toEqual(['c', 'home']);
});

test('only pinned spaces are remembered, and New pins are ungrouped', () => {
  const record = { name: 'Home', named: true, folder: '/Users/me', machine: null };
  const state = parseFile(JSON.stringify({
    groups: [{ name: 'reviews', spaces: ['c'], pinned: ['c'] }],
    pinned: ['home', 'c', 'home'],
    saved: { home: record, c: { name: 'C' }, gone: { name: 'Gone' }, bad: { folder: '/x' } },
  }));
  expect(state.pinned).toEqual(['home']);
  expect(Object.keys(state.saved)).toEqual(['home', 'c']);
  expect(state.saved.c).toEqual({ name: 'C', named: true, folder: null, machine: null });
  state.pinned = [];
  expect(Object.keys(prune(state).saved)).toEqual(['c']);
});

test('a closed pinned space resolves by id or remembered name', () => {
  const saved = { sp1: { name: 'Home', named: true, folder: '/h', machine: null }, sp2: { name: 'x', named: true, folder: null, machine: null }, sp3: { name: 'x', named: true, folder: null, machine: null } };
  expect(closedPin(saved, 'sp1')).toBe('sp1');
  expect(closedPin(saved, 'Home')).toBe('sp1');
  expect(closedPin(saved, 'x')).toBe(null);
  expect(closedPin(saved, 'nope')).toBe(null);
});

test('renaming onto an existing group merges them; New is reserved', () => {
  const groups = fresh();
  rename(groups, 'reviews', 'customer-agent');
  expect(groups).toEqual([{ name: 'customer-agent', spaces: ['a', 'b', 'c'], pinned: ['b'] }]);
  expect(() => rename(groups, 'customer-agent', 'New')).toThrow('ungrouped');
});

test('deleting a group returns its spaces to New', () => {
  const groups = fresh();
  remove(groups, 'reviews');
  expect(groups.map((g) => g.name)).toEqual(['customer-agent']);
});

test('spaces resolve by id, unique name or current', () => {
  const list = () => [{ id: 'sp1', name: 'ca-epic' }, { id: 'sp2', name: 'dup' }, { id: 'sp3', name: 'dup' }];
  expect(resolveSpace('sp2', list, () => 'x')).toBe('sp2');
  expect(resolveSpace('ca-epic', list, () => 'x')).toBe('sp1');
  expect(resolveSpace('current', list, () => 'sp9')).toBe('sp9');
  expect(() => resolveSpace('dup', list, () => 'x')).toThrow('several');
  expect(() => resolveSpace('nope', list, () => 'x')).toThrow('no space');
});

test('a damaged file reads as no groups', () => {
  expect(parse('not json')).toEqual([]);
  expect(parse(JSON.stringify({ groups: [{ name: '' }, { name: 'ok', spaces: [1, 'x'] }] }))).toEqual([
    { name: 'ok', spaces: ['x'], pinned: [] },
  ]);
});

test('parents refuse loops and survive parsing', () => {
  const parents: Record<string, string> = {};
  nest(parents, 'child', 'epic');
  nest(parents, 'grandchild', 'child');
  expect(within(parents, 'grandchild', 'epic')).toBe(true);
  expect(() => nest(parents, 'epic', 'grandchild')).toThrow('above it');
  expect(() => nest(parents, 'epic', 'epic')).toThrow('its own parent');
  nest(parents, 'child', null);
  expect(parents).toEqual({ grandchild: 'child' });
  expect(parseFile(JSON.stringify({ groups: [], parents: { a: 'b', c: 'c', d: 3 } })).parents).toEqual({ a: 'b' });
});
