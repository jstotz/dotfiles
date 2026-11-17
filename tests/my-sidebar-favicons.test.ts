import { expect, mock, test } from 'bun:test';

// The module asks Herdr only when it looks a favicon up, never on import.
const unused = () => {
  throw new Error('not in tests');
};
mock.module('herdr', () => ({ exec: unused, shared: unused, setShared: unused, appHome: unused, checking: unused }));
const { pickFavicon } = await import('../home/dot_config/herdr-app/mods/my-sidebar/git/favicons.js');

test('a favicon at the root beats ones deeper in the repo', () => {
  expect(pickFavicon(['apps/web/public/favicon.svg', 'favicon.svg'])).toBe('favicon.svg');
});

test('in a monorepo, the folder with the fullest set wins over a stray icon', () => {
  const paths = [
    'apps/dashboard/public/apple-touch-icon.png',
    'apps/dashboard/public/favicon-32x32.png',
    'apps/dashboard/public/favicon.ico',
    'apps/simulator/public/favicon.svg',
  ];
  expect(pickFavicon(paths)).toBe('apps/dashboard/public/apple-touch-icon.png');
});

test('within a folder: SVG, then the touch icon, then the largest PNG, then .ico', () => {
  expect(pickFavicon(['public/favicon.ico', 'public/favicon.svg', 'public/apple-touch-icon.png'])).toBe(
    'public/favicon.svg',
  );
  expect(pickFavicon(['public/favicon.ico', 'public/favicon-16x16.png', 'public/favicon-96x96.png'])).toBe(
    'public/favicon-96x96.png',
  );
  expect(pickFavicon(['public/favicon.ico'])).toBe('public/favicon.ico');
});

test("icons belonging to dependencies, tests and examples aren't the repo's", () => {
  expect(
    pickFavicon(['node_modules/x/favicon.svg', 'tests/fixtures/favicon.png', 'examples/site/public/favicon.ico']),
  ).toBeNull();
});

test('only app/, public/ and static/ make icon.svg a favicon', () => {
  expect(pickFavicon(['app/icon.svg'])).toBe('app/icon.svg');
  expect(pickFavicon(['src/components/icon.svg'])).toBeNull();
});
