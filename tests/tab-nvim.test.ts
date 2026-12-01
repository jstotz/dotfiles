import { expect, test } from 'bun:test';
import { luaString, parseLoc, pickNvim, tabSocket } from '../home/dot_local/lib/tab-nvim/main';

test('locations take an optional line, column and text', () => {
  expect(parseLoc('src/a.ts')).toEqual({ path: 'src/a.ts' });
  expect(parseLoc('src/a.ts:12')).toEqual({ path: 'src/a.ts', line: 12 });
  expect(parseLoc('src/a.ts:12:3')).toEqual({ path: 'src/a.ts', line: 12, col: 3 });
  expect(parseLoc('src/a.ts:12: null check: x')).toEqual({ path: 'src/a.ts', line: 12, text: 'null check: x' });
  expect(parseLoc('src/a.ts:12:3: msg')).toEqual({ path: 'src/a.ts', line: 12, col: 3, text: 'msg' });
});

test('the socket follows herdr-nvim tab keys', () => {
  expect(tabSocket('spd345f50ce95d224ac52b5b10dc306cfd', 'tbfba6090e3475517538a2dd1de0c82256', '/T'))
    .toBe('/T/herdr-nvim/app/spd345f50ce9_tbfba6090e34.sock');
  expect(tabSocket('w1', 't2', '/T')).toBe('/T/herdr-nvim/app/w1_t2.sock');
});

test('the herdr-nvim pane wins over a plain nvim, which wins over nothing', () => {
  const agent = { terminal: 't1', pane: 'p1', argv: ['claude'] };
  const plain = { terminal: 't2', pane: 'p2', argv: ['nvim', 'x.ts'], pid: 9 };
  const sidebar = {
    terminal: 't3', pane: 'p3', labels: { 'herdr-nvim.sidebar': 'tb' },
    argv: ['nvim', '--server', '/s.sock', '--remote-ui'],
  };
  expect(pickNvim([agent])).toBeNull();
  expect(pickNvim([agent, plain])).toEqual({ kind: 'nvim', terminal: 't2', pane: 'p2', pid: 9, listen: undefined });
  expect(pickNvim([agent, plain, sidebar])).toEqual({ kind: 'herdr-nvim', terminal: 't3', pane: 'p3', socket: '/s.sock' });
  expect(pickNvim([{ terminal: 't4', pane: 'p4', argv: ['nvim', '--server', '/x', '--remote-ui'] }])).toBeNull();
});

test('Lua strings survive closing brackets', () => {
  for (const s of ['a]]b', '[{"a":1}]', 'x]', 'y]=', '\nlead']) {
    const lit = luaString(s);
    const eq = lit.match(/^\[(=*)\[/)![1];
    expect(lit.slice(eq.length + 3, lit.length - eq.length - 2)).toBe(s);
    expect(lit.slice(eq.length + 3, -1).includes(`]${eq}]`)).toBe(false);
  }
});
