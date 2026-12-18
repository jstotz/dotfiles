import { beforeEach, expect, test } from 'bun:test';

// Fakes for the hs.* calls the Spoon makes. The socket and timer record what the Spoon does and
// let a test play Chrome's side of the handoff.
type Callback = (event: string, socket: FakeSocket, data?: unknown) => void;
class FakeSocket {
  callback: Callback = () => {};
  path: string | null = null;
  written: string[] = [];
  isConnected = false;
  setCallback(cb: Callback) { this.callback = cb; return this; }
  connectUnix(path: string) { this.path = path; return this; }
  write(text: string) { this.written.push(text); return this; }
  readAvailable() { return this; }
  disconnect() { this.isConnected = false; return this; }
  // Chrome's side
  accept() { this.isConnected = true; this.callback('connected', this); }
  reply(text: string) { this.callback('data', this, new TextEncoder().encode(text)); }
  fail(error: string) { this.callback('error', this, error); }
}
let sockets: FakeSocket[] = [];
let timers: { seconds: number; fire: () => void; stopped: boolean }[] = [];
let launches: string[][] = [];

(globalThis as any).hs = {
  // Like hs.http.urlParts, keeps the host's case and returns null for links it can't parse.
  http: {
    urlParts: (href: string) => {
      if (!URL.canParse(href)) return null;
      const u = new URL(href);
      return { host: u.host.replace(/:\d+$/, ''), path: u.pathname };
    },
  },
  fs: { homeDirectory: () => '/Users/someone' },
  socket: {
    create: () => { const s = new FakeSocket(); sockets.push(s); return s; },
    decodeText: (bytes: Uint8Array) => new TextDecoder().decode(bytes),
  },
  timer: {
    doAfter: (seconds: number, fire: () => void) => {
      const t = { seconds, fire, stopped: false, stop() { t.stopped = true; return t; } };
      timers.push(t);
      return t;
    },
  },
  task: {
    create: (path: string, args: string[]) => ({ start: () => { launches.push([path, ...args]); } }),
  },
};

const router = require('../home/dot_config/Hammerspoon2/Spoons/ChromeProfileRouter/init.js');

beforeEach(() => {
  router.rules = [
    { profile: 'Personal', domains: ['youtube.com', 'fastmail.com'], githubOwners: ['me'] },
    { profile: 'Work', githubOwners: ['employer', 'Employer-Samples'] },
  ];
  router.defaultProfile = 'Other';
  sockets = [];
  timers = [];
  launches = [];
  console.log = () => {};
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

const launched = (url: string, profile: string) =>
  ['/usr/bin/open', '-na', 'Google Chrome', '--args', `--profile-directory=${profile}`, url];

test('a link is handed to the running Chrome over its socket, without starting Chrome', () => {
  router.open('https://youtube.com/watch?v=x');
  const [socket] = sockets;
  expect(socket.path).toBe('/Users/someone/Library/Application Support/Google/Chrome/SingletonSocket');
  socket.accept();
  expect(socket.written).toEqual([
    ['START', '/', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '--profile-directory=Personal', 'https://youtube.com/watch?v=x'].join('\0'),
  ]);
  socket.reply('ACK');
  expect(socket.isConnected).toBe(false);
  expect(timers[0].stopped).toBe(true);
  expect(launches).toEqual([]);
});

test('Chrome is started instead when the handoff fails', () => {
  const url = 'https://example.com/';
  const failures: [string, (s: FakeSocket) => void][] = [
    ['no socket, as when Chrome is not running', (s) => s.fail('No such file or directory')],
    ['Chrome is quitting', (s) => { s.accept(); s.reply('SHUTDOWN'); }],
    ['the connection closes without a reply', (s) => { s.accept(); s.callback('disconnected', s); }],
    ['Chrome does not reply in time', (s) => { s.accept(); timers.at(-1)!.fire(); }],
  ];
  for (const [why, fail] of failures) {
    launches = [];
    router.open(url);
    fail(sockets.at(-1)!);
    expect(launches, why).toEqual([launched(url, 'Other')]);
  }
});

test('a failed handoff starts Chrome only once, however many failures follow', () => {
  router.open('https://example.com/');
  const [socket] = sockets;
  socket.fail('refused');
  socket.callback('disconnected', socket);
  timers[0].fire();
  expect(launches).toHaveLength(1);
});
