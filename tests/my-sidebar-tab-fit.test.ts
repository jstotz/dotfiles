import { expect, test } from 'bun:test';
import { tabFit } from '../home/dot_config/herdr-app/mods/my-sidebar/views/tab-fit.js';

test('titles go as the sidebar narrows, Automations first', () => {
  const shown = (w: number, a = true) => { const f = tabFit(w, a)!; return [f.pad, f.artifacts, Boolean(f.automations)]; };
  expect(shown(Infinity)).toEqual([10, true, true]);
  expect(shown(440)).toEqual([6, true, true]);
  expect(shown(355)).toEqual([6, true, false]);
  expect(shown(268)).toEqual([6, false, false]);
  expect(shown(356, false)).toEqual([10, true, false]);
  expect(tabFit(360, true)).toBe(tabFit(400, true));
});
