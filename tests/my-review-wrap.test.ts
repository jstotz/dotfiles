import { expect, test } from 'bun:test';
import { breaks, wrapSpans } from '../home/dot_config/herdr-app/mods/my-review/wrap.js';

test('short lines are left alone', () => {
  expect(breaks('const a = 1;', 40)).toEqual([0]);
  const spans = [{ text: 'const', cls: 'kw' }, { text: ' a', cls: '' }];
  expect(wrapSpans(spans, 40)).toEqual([spans]);
});

test('lines break after the last space in the back half', () => {
  // "aaaa bbbb cccc" at 10 columns: "aaaa bbbb " then "cccc".
  expect(breaks('aaaa bbbb cccc', 10)).toEqual([0, 10]);
});

test('a long word breaks mid-word', () => {
  expect(breaks('x'.repeat(25), 10)).toEqual([0, 10, 20]);
  // The only space is in the front half, so it is ignored.
  expect(breaks('ab ' + 'x'.repeat(20), 10)).toEqual([0, 10, 20]);
});

test('spans crossing a break are split and keep their class', () => {
  const lines = wrapSpans([{ text: 'foo(', cls: 'fn' }, { text: '"a long string"', cls: 'str' }, { text: ')', cls: '' }], 12);
  expect(lines.map((l) => l.map((s) => s.text).join(''))).toEqual(['foo("a long ', 'string")']);
  expect(lines[0]).toEqual([{ text: 'foo(', cls: 'fn' }, { text: '"a long ', cls: 'str' }]);
  expect(lines[1]).toEqual([{ text: 'string"', cls: 'str' }, { text: ')', cls: '' }]);
});

test('no line is longer than the column count', () => {
  const text = 'let result = someFunction(argumentOne, argumentTwo, argumentThree) + anotherCall(x);';
  for (const cols of [8, 13, 20, 33]) {
    const lines = wrapSpans([{ text, cls: '' }], cols).map((l) => l.map((s) => s.text).join(''));
    expect(lines.join('')).toBe(text);
    for (const l of lines) expect(l.length).toBeLessThanOrEqual(cols);
  }
});
