import { expect, test } from 'bun:test';
import { changedRanges, emphasize, markSpans } from '../home/dot_config/herdr-app/mods/my-review/intraline.js';

const marked = (text: string, ranges: number[][]) =>
  ranges.reduceRight((s, [a, b]) => `${s.slice(0, a)}[${s.slice(a, b)}]${s.slice(b)}`, text);

test('marks the words that changed between a removed and an added line', () => {
  const a = '// any status: an errored connection';
  const b = '// any status but disconnected: an';
  const [ra, rb] = changedRanges(a, b)!;
  expect(marked(a, ra)).toBe('// any status[: an errored connection]');
  expect(marked(b, rb)).toBe('// any status [but disconnected: an]');
});

test('keeps separate changes apart but joins changes split by a space', () => {
  const [ra, rb] = changedRanges('x = foo(a, b);', 'x = bar(a, c);')!;
  expect(marked('x = foo(a, b);', ra)).toBe('x = [foo](a, [b]);');
  expect(marked('x = bar(a, c);', rb)).toBe('x = [bar](a, [c]);');
  expect(marked('a b c', changedRanges('a b c', 'x y z')![0])).toBe('[a b c]');
});

test('leaves a rewritten line unmarked', () => {
  expect(changedRanges('return 1', "throw new Error('totally different')")).toBeNull();
});

test('cuts spans at range edges and keeps their classes', () => {
  expect(markSpans([{ text: 'const ', cls: 'keyword' }, { text: 'x = 1', cls: '' }], [[4, 7]])).toEqual([
    { text: 'cons', cls: 'keyword' },
    { text: 't ', cls: 'keyword', emph: true },
    { text: 'x', cls: '', emph: true },
    { text: ' = 1', cls: '' },
  ]);
});

test('pairs the nth removed line with the nth added line of a run', () => {
  const row = (kind: string, text: string) => ({ kind, text, spans: [{ text, cls: '' }] });
  const rows = emphasize([row(' ', 'same'), row('-', 'let a = 1'), row('-', 'gone'), row('+', 'let a = 2')], (r) => r.text);
  expect(rows[1].spans.filter((s) => s.emph).map((s) => s.text)).toEqual(['1']);
  expect(rows[3].spans.filter((s) => s.emph).map((s) => s.text)).toEqual(['2']);
  expect(rows[2].spans).toEqual([{ text: 'gone', cls: '' }]);
});
