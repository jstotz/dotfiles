import { expect, test } from 'bun:test';
import { fitsBeside, textWidth } from '../home/dot_config/herdr-app/mods/my-sidebar/views/fit.js';

test('estimates narrow, wide and capital letters differently', () => {
  expect(textWidth('iiii', 10)).toBeLessThan(textWidth('mmmm', 10));
  expect(textWidth('abcd', 10)).toBeLessThan(textWidth('ABCD', 10));
  expect(textWidth('', 13)).toBe(0);
  expect(textWidth('ab', 20)).toBeCloseTo(2 * textWidth('ab', 10));
});

test('a long name wraps, a short one fits', () => {
  const long = '#1041 Send invitees straight to sign-up and ask members for their phone number';
  expect(fitsBeside('ca-epic', 13, 200, 60)).toBe(true);
  expect(fitsBeside(long, 13, 200, 60)).toBe(false);
  // Without a measured width, nothing wraps.
  expect(fitsBeside(long, 13, undefined, 60)).toBe(true);
});
