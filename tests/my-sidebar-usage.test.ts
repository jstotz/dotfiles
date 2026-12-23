import { expect, test } from 'bun:test';
import {
  PROVIDERS, count, headline, keepResets, level, pace, paceText, readCost, readUsage, span,
} from '../home/dot_config/herdr-app/mods/my-sidebar/git/usage.js';

const [claude, codex] = PROVIDERS;
const HOUR = 3600000;
const now = Date.parse('2026-12-23T12:00:00Z');
const at = (hours: number) => new Date(now + hours * HOUR).toISOString();
const win = (used: number, hours: number | null, minutes = 300, main = true) => ({
  title: 'x', main, used, minutes, resetsAt: hours === null ? null : now + hours * HOUR,
});
const claudeOut = JSON.stringify([{
  provider: 'claude',
  usage: {
    loginMethod: 'Some Org',
    primary: { usedPercent: 7, windowMinutes: 300 },
    secondary: { usedPercent: 40, windowMinutes: 10080, resetsAt: at(84) },
    tertiary: null,
    extraRateWindows: [{ id: 'f', title: 'Fable only', window: { usedPercent: 95, windowMinutes: 10080, resetsAt: at(84) } }],
  },
}]);

test('reads Claude windows, with model limits kept out of the headline', () => {
  const r = readUsage(claude, claudeOut);
  expect(r.plan).toBeNull();
  expect(r.windows.map((w) => [w.title, w.used, w.main])).toEqual([
    ['Session', null, true], ['Weekly', 40, true], ['Fable only', 95, false],
  ]);
  expect(headline(r.windows, now)).toBe(40);
});

test('keeps a session that has a reset time, and a reset time a later read leaves out', () => {
  const r = readUsage(claude, JSON.stringify([{ provider: 'claude', usage: { primary: { usedPercent: 30, windowMinutes: 300, resetsAt: at(2) } } }]));
  expect(headline(r.windows, now)).toBe(30);
  expect(keepResets([win(5, null)], [win(4, 9)], now)[0].resetsAt).toBe(now + 9 * HOUR);
  expect(keepResets([win(5, null)], [win(4, -1)], now)[0].resetsAt).toBeNull();
});

test('reads an account without a session limit, and drops the provider from its plan', () => {
  const r = readUsage(claude, JSON.stringify([{
    provider: 'claude', usage: { loginMethod: 'Claude Max 20x', primary: null, secondary: { usedPercent: 7, windowMinutes: 10080 } },
  }]));
  expect(r.plan).toBe('Max 20x');
  expect(r.windows.map((w) => w.title)).toEqual(['Weekly']);
});

test('reads Codex with only a weekly window', () => {
  const r = readUsage(codex, JSON.stringify([{
    provider: 'codex', openaiDashboard: { accountPlan: 'Pro 5x' },
    usage: { primary: null, secondary: { usedPercent: 1, windowMinutes: 10080 } },
  }]));
  expect(r.plan).toBe('Pro 5x');
  expect(r.windows.map((w) => w.title)).toEqual(['Weekly']);
});

test('reports provider errors and unreadable output', () => {
  expect(() => readUsage(claude, '[{"provider":"claude","error":{"message":"HTTP 403"}}]')).toThrow('HTTP 403');
  expect(() => readUsage(claude, 'nope')).toThrow('no readable answer');
});

test('a window past its reset has no headline', () => {
  expect(headline([win(80, -1)], now)).toBeNull();
  expect(headline([win(80, -1), win(10, 5)], now)).toBe(10);
});

test('levels', () => {
  expect([74, 75, 89, 90].map(level)).toEqual(['ok', 'warn', 'warn', 'critical']);
});

test('projects whether a window lasts', () => {
  // Half of a 5-hour window gone.
  expect(pace(win(20, 2.5), now)?.projected).toBeCloseTo(40);
  expect(paceText(win(20, 2.5), now)).toBe('Lasts until reset, at ~40% used');
  expect(paceText(win(75, 2.5), now)).toBe('Runs out in ~50m, 1h 40m before reset');
  expect(paceText(win(100, 2.5), now)).toBe('Limit reached');
  expect(pace(win(5, 4.95), now)).toBeNull();
  expect(pace(win(5, null), now)).toBeNull();
});

test('sums models over days', () => {
  const day = (modelName: string, totalTokens: number) => ({ modelBreakdowns: [{ modelName, totalTokens }] });
  const r = readCost(claude, JSON.stringify([{
    provider: 'claude', sessionTokens: 5, sessionCostUSD: 1, last30DaysTokens: 100, last30DaysCostUSD: 9,
    daily: [day('a', 40), day('b', 50), day('a', 20)],
  }]));
  expect(r).toEqual({ today: { tokens: 5, cost: 1 }, month: { tokens: 100, cost: 9 }, topModel: 'a' });
});

test('formats', () => {
  expect([span(30000 / 2), span(4 * 60000), span(2 * HOUR), span(126 * HOUR)]).toEqual(['under 1m', '4m', '2h', '5d 6h']);
  expect([count(950), count(1234567), count(7994297367)]).toEqual(['950', '1.2M', '8.0B']);
});
