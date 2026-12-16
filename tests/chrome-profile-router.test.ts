import { beforeEach, expect, test } from 'bun:test';

// Stands in for hs.http.urlParts, which, like it, keeps the host's case and returns null for
// links it can't parse.
(globalThis as any).hs = {
  http: {
    urlParts: (href: string) => {
      if (!URL.canParse(href)) return null;
      const u = new URL(href);
      return { host: u.host.replace(/:\d+$/, ''), path: u.pathname };
    },
  },
};

const router = require('../home/dot_config/Hammerspoon2/Spoons/ChromeProfileRouter/init.js');

beforeEach(() => {
  router.rules = [
    { profile: 'Personal', domains: ['youtube.com', 'fastmail.com'], githubOwners: ['me'] },
    { profile: 'Work', githubOwners: ['employer', 'Employer-Samples'] },
  ];
  router.defaultProfile = 'Other';
});

test('a domain rule matches the domain and its subdomains, in any case', () => {
  expect(router.profileFor('https://youtube.com/')).toBe('Personal');
  expect(router.profileFor('https://WWW.YouTube.com:443/watch?v=x')).toBe('Personal');
  expect(router.profileFor('https://app.fastmail.com/mail/Inbox')).toBe('Personal');
});

test('a GitHub owner rule matches the owner, its repos and its org pages', () => {
  expect(router.profileFor('https://github.com/me')).toBe('Personal');
  expect(router.profileFor('https://github.com/Me/dotfiles/pull/1')).toBe('Personal');
  expect(router.profileFor('https://github.com/employer/app/issues/3')).toBe('Work');
  expect(router.profileFor('https://github.com/orgs/employer/projects')).toBe('Work');
  expect(router.profileFor('https://github.com/employer-samples/x')).toBe('Work');
});

test('the first matching rule wins', () => {
  router.rules = [...router.rules, { profile: 'Late', domains: ['youtube.com'] }];
  expect(router.profileFor('https://youtube.com/')).toBe('Personal');
});

test('anything else, lookalikes and unparseable links open in the default profile', () => {
  expect(router.profileFor('https://github.com/meme/repo')).toBe('Other');
  expect(router.profileFor('https://github.com/pulls')).toBe('Other');
  expect(router.profileFor('https://notyoutube.com/')).toBe('Other');
  expect(router.profileFor('https://youtube.com.evil.example/')).toBe('Other');
  expect(router.profileFor('https://example.com/?u=https://youtube.com')).toBe('Other');
  expect(router.profileFor('https://evil.example/github.com/me')).toBe('Other');
  expect(router.profileFor('not a url')).toBe('Other');
});

test('settings are read when used, so changing them after loading takes effect', () => {
  router.defaultProfile = 'Changed';
  expect(router.profileFor('https://example.com/')).toBe('Changed');
});
