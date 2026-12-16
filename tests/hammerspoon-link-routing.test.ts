import { expect, test } from 'bun:test';
import { profileFor as profileForParts } from '../home/dot_config/Hammerspoon2/link-routing.js';

// Stands in for hs.http.urlParts, which, like it, keeps the host's case and returns null for
// links it can't parse.
const urlParts = (href: string) => {
  if (!URL.canParse(href)) return null;
  const u = new URL(href);
  return { host: u.host.replace(/:\d+$/, ''), path: u.pathname };
};
const profileFor = (href: string) => profileForParts(urlParts(href));

const PERSONAL = 'Default';
const RELEASE = 'Profile 1';
const AXLEAUTO = 'Profile 3';

test('personal sites and my own GitHub open in Personal', () => {
  expect(profileFor('https://www.youtube.com/watch?v=x')).toBe(PERSONAL);
  expect(profileFor('https://youtu.be/x')).toBe(PERSONAL);
  expect(profileFor('https://app.fastmail.com/mail/Inbox')).toBe(PERSONAL);
  expect(profileFor('https://github.com/jstotz')).toBe(PERSONAL);
  expect(profileFor('https://github.com/JStotz/dotfiles/pull/1')).toBe(PERSONAL);
});

test('the Release orgs open in Release', () => {
  expect(profileFor('https://github.com/releasehub-com/app/issues/3')).toBe(RELEASE);
  expect(profileFor('https://github.com/orgs/releasehub-com/projects')).toBe(RELEASE);
  expect(profileFor('https://github.com/awesome-release/x')).toBe(RELEASE);
  expect(profileFor('https://github.com/releasehub-samples/y/pull/2')).toBe(RELEASE);
});

test('other GitHub links and AxleAuto tools open in AxleAuto', () => {
  expect(profileFor('https://github.com/axleauto/api')).toBe(AXLEAUTO);
  expect(profileFor('https://github.com/pulls')).toBe(AXLEAUTO);
  expect(profileFor('https://github.com/jstotzfoo/repo')).toBe(AXLEAUTO);
  expect(profileFor('https://app.axleauto.ai/x')).toBe(AXLEAUTO);
  expect(profileFor('https://axleauto.sentry.io/issues/')).toBe(AXLEAUTO);
  expect(profileFor('https://claude.ai/chat/abc')).toBe(AXLEAUTO);
  expect(profileFor('https://vercel.com/axleauto')).toBe(AXLEAUTO);
});

test('hosts match without case, lookalikes do not match, and unparseable links fall back', () => {
  expect(profileFor('https://WWW.YouTube.com:443/x')).toBe(PERSONAL);
  expect(profileFor('https://user@fastmail.com/')).toBe(PERSONAL);
  expect(profileFor('https://notyoutube.com/')).toBe(AXLEAUTO);
  expect(profileFor('https://youtube.com.evil.example/')).toBe(AXLEAUTO);
  expect(profileFor('https://example.com/?u=https://youtube.com')).toBe(AXLEAUTO);
  expect(profileFor('not a url')).toBe(AXLEAUTO);
});
