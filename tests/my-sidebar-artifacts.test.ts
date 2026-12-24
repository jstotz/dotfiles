import { expect, test } from 'bun:test';
import { isMarkdown, isUnseen, movePin, pinnedRows, search, toRows } from '../home/dot_config/herdr-app/mods/my-sidebar/git/artifact-list.js';

const claude = [
  { url: 'https://claude.ai/artifact/AAA', title: 'Alert triage', description: 'What each alert means', last: '2026-12-01T00:00:00Z' },
  { url: 'https://claude.ai/code/artifact/0123456789', title: null, description: 'Claude Doc', last: '2026-12-03T00:00:00Z' },
];
const files = [{ path: '/x/briefing.md', title: 'Daily briefing', description: 'Two spaces need you', modified: Date.parse('2026-12-02T00:00:00Z') }];
const rows = toRows(claude, files);

test('claude.ai artifacts and local files are one list, newest first', () => {
  expect(rows.map((r) => [r.title, r.kind])).toEqual([['Doc 01234567', 'Doc'], ['Daily briefing', 'File'], ['Alert triage', 'Page']]);
  expect(toRows(null, null)).toEqual([]);
});

test('search needs every word, in any of the title, description, kind or path', () => {
  const titles = (text: string) => search(rows, text).map((r) => r.title);
  expect(titles('ALERT means')).toEqual(['Alert triage']);
  expect(titles('file spaces')).toEqual(['Daily briefing']);
  expect(titles('briefing.md')).toEqual(['Daily briefing']);
  expect(titles('alert briefing')).toEqual([]);
  expect(titles('  ')).toHaveLength(3);
});

test('pins keep their order, take current titles, and outlive their rows', () => {
  const pins = [{ id: '/x/gone.md', title: 'Gone', local: true }, { id: '/x/briefing.md', title: 'Old name', local: true }];
  expect(pinnedRows(pins, rows).map((r) => [r.title, Boolean(r.missing)])).toEqual([['Gone', true], ['Daily briefing', false]]);
  expect(movePin(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a']);
  expect(movePin(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b']);
  expect(movePin(['a'], 0, 3)).toEqual(['a']);
});

test('only a local file changed since it was seen is unseen', () => {
  const [doc, file] = rows;
  expect(isUnseen(file, {})).toBe(true);
  expect(isUnseen(file, { [file.id]: file.at })).toBe(false);
  expect(isUnseen(file, { [file.id]: file.at - 5000 })).toBe(true);
  expect(isUnseen(doc, {})).toBe(false);
  expect(isUnseen({ ...file, missing: true }, {})).toBe(false);
});

test('Markdown by extension', () => {
  expect([isMarkdown('/a/b.MD'), isMarkdown('/a/b.png'), isMarkdown('/a/md')]).toEqual([true, false, false]);
});
