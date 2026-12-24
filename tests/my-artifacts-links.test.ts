import { expect, test } from 'bun:test';
import { findSpace, spaceRef } from '../home/dot_config/herdr-app/mods/my-artifacts/links.js';

test('only herdr://space links name a space', () => {
  expect(spaceRef('herdr://space/sp12ab')).toBe('sp12ab');
  expect(spaceRef('herdr://space/hub/sp1')).toBe('hub/sp1');
  expect(spaceRef('herdr://space/Faster%20Linter')).toBe('Faster Linter');
  expect(spaceRef('herdr://space/100%')).toBe('100%');
  expect(spaceRef('https://github.com/a/b')).toBeNull();
  expect(spaceRef('herdr://space/')).toBeNull();
});

test('a space is found by its ID, else its name', () => {
  const spaces = [{ id: 'sp1', name: 'sp2' }, { id: 'sp2', name: 'Faster Linter' }];
  expect(findSpace('sp2', spaces)?.id).toBe('sp2');
  expect(findSpace('faster linter', spaces)?.id).toBe('sp2');
  expect(findSpace('Gone', spaces)).toBeNull();
});
