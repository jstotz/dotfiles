import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Artifact, combine, fromCall, fromName, lastJsonArray, localFiles, markdownInfo, merge, projectDir, record, writtenTitle } from '../home/dot_local/lib/herdr-artifacts/main';

test('a published page is created, titled from its description or file', () => {
  const hit = fromCall('Artifact', { file_path: '/tmp/x/metric-alert-triage.html', description: 'Triage of each alert' },
    'Published /tmp/x/metric-alert-triage.html at https://claude.ai/artifact/PUtLM8 (Version 1)');
  expect(hit).toEqual({ url: 'https://claude.ai/artifact/PUtLM8', created: true, title: null, description: 'Triage of each alert', name: 'metric-alert-triage' });
});

test('an artifact made from a type takes the new URL, not the type', () => {
  const hit = fromCall('Artifact', { type_url: 'https://claude.ai/artifact/TYPE', title: 'Alert routing' },
    'Created a new Artifact at https://claude.ai/artifact/NEW1 (version 1) from the Artifact type https://claude.ai/artifact/TYPE');
  expect(hit?.url).toBe('https://claude.ai/artifact/NEW1');
  expect(hit?.created).toBe(true);
  expect(hit?.title).toBe('Alert routing');
});

test('republishing to a URL, comments and data are uses, not creations', () => {
  expect(fromCall('Artifact', { url: 'https://claude.ai/artifact/A1', file_path: '/x/p.html' }, 'Published /x/p.html at https://claude.ai/artifact/A1')?.created).toBe(false);
  expect(fromCall('ArtifactComments', { action: 'read', url: 'https://claude.ai/artifact/C1' }, '')).toEqual({ url: 'https://claude.ai/artifact/C1', created: false, title: null, description: null });
  expect(fromCall('Artifact', { action: 'quickstart', intent: 'other' }, 'types…')).toBeNull();
});

test('Claude Docs: a new doc is created with its name; edits to one are uses', () => {
  expect(fromCall('mcp__claude_ai_Claude_Docs__batch', { container: { kind: 'project', create: { name: 'Plan' } } }, 'made https://claude.ai/artifact/D1'))
    .toEqual({ url: 'https://claude.ai/artifact/D1', created: true, title: 'Plan', description: 'Claude Doc' });
  expect(fromCall('mcp__claude_ai_Claude_Docs__update', { container: { kind: 'project', id: 'D1' } }, '')?.url).toBe('https://claude.ai/code/artifact/D1');
  expect(fromCall('mcp__claude_ai_Claude_Docs__read', { ref: { object: 'project', id: 'D2' } }, 'x\n# Rollout plan\nbody')?.title).toBe('Rollout plan');
});

test('a Claude Docs read gives the doc its name and share link', () => {
  const result = [{ type: 'text', text: '{"verdict":"allow","value":{"name":"Scheduled tasks — design"},"frame":{"slug":"D3","artifactUrl":"https://claude.ai/artifact/SHARE3"}}\n\nThis doc takes suggestions.' }];
  const found = new Map<string, Artifact>();
  // As scan passes it: the result's text parts, not their JSON.
  const hit = fromCall('mcp__claude_ai_Claude_Docs__read', { ref: { object: 'project', id: 'D3' } }, result.map((p) => p.text).join('\n'));
  expect(hit).toMatchObject({ url: 'https://claude.ai/code/artifact/D3', title: 'Scheduled tasks — design', share: 'https://claude.ai/artifact/SHARE3' });
  record(found, hit!, '2026-01-01', 's1');
  expect(found.get(hit!.url)?.share).toBe('https://claude.ai/artifact/SHARE3');
});

test('calls fold into one entry per URL, keeping titles, times and sessions', () => {
  const found = new Map<string, Artifact>();
  record(found, { url: 'u', created: true, title: 'T', description: null }, '2026-01-02', 's1');
  record(found, { url: 'u', created: false, title: null, description: 'D' }, '2026-01-05', 's2');
  expect(found.get('u')).toMatchObject({ url: 'u', title: 'T', description: 'D', created: true, first: '2026-01-02', last: '2026-01-05', sessions: ['s1', 's2'] });
  // A later title wins, whichever session file is read first.
  record(found, { url: 'u', created: false, title: 'Older', description: null }, '2026-01-01', 's3');
  record(found, { url: 'u', created: false, title: 'Newer', description: null }, '2026-01-09', 's4');
  expect(found.get('u')?.title).toBe('Newer');
});

test('transcript folders follow Claude Code naming', () => {
  expect(projectDir('/Users/me/worktrees/toretto/ca-epic')).toMatch(/projects\/-Users-me-worktrees-toretto-ca-epic$/);
});

test('the JSON array at the end of an answer is found past any prose', () => {
  expect(lastJsonArray('Here you go:\n[{"url":"a","title":"T"}]')).toEqual([{ url: 'a', title: 'T' }]);
  expect(lastJsonArray('no json here')).toBeNull();
});

test('a doc seen by its share link and by its id is one entry, under the share link', () => {
  const a = (url: string, title: string | null, created: boolean, last: string, s: string): Artifact => ({ url, title, description: 'Claude Doc', created, first: last, last, sessions: [s] });
  const out = merge([a('https://claude.ai/artifact/SLUG', 'Plan', true, '2026-01-01', 's1'), a('https://claude.ai/code/artifact/uuid-1', 'Plan', false, '2026-01-04', 's2'), a('https://claude.ai/code/artifact/uuid-2', 'Untitled', false, '2026-01-02', 's3')]);
  expect(out.map((x) => x.url)).toEqual(['https://claude.ai/artifact/SLUG', 'https://claude.ai/code/artifact/uuid-2']);
  expect(out[0]).toMatchObject({ created: true, last: '2026-01-04', sessions: ['s1', 's2'] });
});

test('a doc seen by its id is merged into its share link by that link, even untitled', () => {
  const a = (url: string, title: string | null, last: string, s: string, share?: string): Artifact => ({ url, title, description: 'Claude Doc', created: false, first: last, last, sessions: [s], ...(share && { share }) });
  const out = merge([a('https://claude.ai/code/artifact/id-1', null, '2026-01-05', 's2', 'https://claude.ai/artifact/S1'), a('https://claude.ai/artifact/S1', 'Plan', '2026-01-01', 's1')]);
  expect(out).toHaveLength(1);
  expect(out[0]).toMatchObject({ url: 'https://claude.ai/artifact/S1', title: 'Plan', last: '2026-01-05', sessions: ['s1', 's2'] });
  // Seen only by its id: listed by its share link.
  expect(merge([a('https://claude.ai/code/artifact/id-2', null, '2026-01-05', 's3', 'https://claude.ai/artifact/S2')])[0].url).toBe('https://claude.ai/artifact/S2');
});

test('a file name becomes a readable title', () => {
  expect(fromName('metric-alert-triage')).toBe('Metric alert triage');
});

test('a page title comes from the HTML a session wrote or edited', () => {
  expect(writtenTitle('Write', { file_path: '/t/p.html', content: '<html><head><title>Metric Alert Triage, Nov 3-9</title>' })).toBe('Metric Alert Triage, Nov 3-9');
  expect(writtenTitle('Edit', { file_path: '/t/p.html', new_string: '<title>Renamed</title>' })).toBe('Renamed');
  expect(writtenTitle('Write', { file_path: '/t/notes.md', content: '<title>x</title>' })).toBeNull();
});

test('the artifacts connector: a slug resolves to the link its answer pairs it with', () => {
  const slug = '96115e03-ec48-4f21-8487-d6fddb4c762d';
  const published = fromCall('mcp__claude-artifacts__publish_files', { title: 'Review' },
    `{"slug":"${slug}","title":"Review","url":"https://claude.ai/artifact/KXoLk1E3UZRAVyqGy8Di6x"}`);
  expect(published).toMatchObject({ url: 'https://claude.ai/artifact/KXoLk1E3UZRAVyqGy8Di6x', created: true, slug });
  const edited = fromCall('mcp__claude-artifacts__edit_version', { slug },
    `{"seq":2,"slug":"${slug}","title":"Review","url":"https://claude.ai/artifact/KXoLk1E3UZRAVyqGy8Di6x"}`);
  expect(edited).toMatchObject({ url: 'https://claude.ai/artifact/KXoLk1E3UZRAVyqGy8Di6x', created: false, slug });
  expect(fromCall('mcp__claude-artifacts__get_artifact', { slug }, 'ok')?.url).toBe(`https://claude.ai/artifact/${slug}`);
});

test('a page seen by its link and by its slug is one entry, under its link', () => {
  const slug = '96115e03-ec48-4f21-8487-d6fddb4c762d';
  const found = new Map<string, Artifact>();
  record(found, { url: 'https://claude.ai/artifact/KXoLk1E3UZRAVyqGy8Di6x', created: true, title: 'Review', description: null, slug }, '2026-12-02T22:01:00Z', 's1');
  record(found, { url: `https://claude.ai/artifact/${slug}`, created: false, title: null, description: null, slug }, '2026-12-03T15:22:00Z', 's2');
  const list = merge([...found.values()]);
  expect(list).toHaveLength(1);
  expect(list[0]).toMatchObject({ url: 'https://claude.ai/artifact/KXoLk1E3UZRAVyqGy8Di6x', title: 'Review', created: true, last: '2026-12-03T15:22:00Z', sessions: ['s1', 's2'] });
});

test("transcripts' lists combine as their calls would, whichever is read first", () => {
  const early: Artifact = { url: 'u', title: 'Old', titled: '1', description: 'was', created: true, first: '1', last: '1', sessions: ['a'], name: 'n' };
  const late: Artifact = { url: 'u', title: 'New', titled: '2', description: 'is', created: false, first: '2', last: '3', sessions: ['b'] };
  for (const order of [[early, late], [late, early]]) {
    const found = new Map<string, Artifact>();
    for (const a of order) combine(found, a);
    expect(found.get('u')).toMatchObject({ title: 'New', description: 'is', created: true, first: '1', last: '3', name: 'n' });
    expect(found.get('u')!.sessions.sort()).toEqual(['a', 'b']);
  }
  expect(early.sessions).toEqual(['a']);
});

test("a Markdown file's title and description", () => {
  expect(markdownInfo('# Daily **briefing**\n\n> aside\n\nTwo [spaces](x) need you.\n')).toEqual({ title: 'Daily briefing', description: 'Two spaces need you.' });
  expect(markdownInfo('---\ntitle: "Mine"\ndescription: What it is\n---\n# Other\ntext')).toEqual({ title: 'Mine', description: 'What it is' });
  expect(markdownInfo('- a\n- b\n')).toEqual({ title: null, description: null });
});

test('local files: any type, last changed first, no hidden or half-written ones', () => {
  const dir = mkdtempSync(join(tmpdir(), 'herdr-artifacts-'));
  mkdirSync(join(dir, 'sub'));
  const put = (name: string, text: string, at: number) => { writeFileSync(join(dir, name), text); utimesSync(join(dir, name), at, at); };
  put('briefing.md', '# Briefing\nHello', 100);
  put('sub/chart.png', 'x', 200);
  put('.hidden.md', '# No', 300);
  put('briefing.md.tmp', '# No', 300);
  expect(localFiles(dir)).toEqual([
    { path: join(dir, 'sub/chart.png'), title: 'chart.png', description: null, modified: 200000 },
    { path: join(dir, 'briefing.md'), title: 'Briefing', description: 'Hello', modified: 100000 },
  ]);
  expect(localFiles(join(dir, 'none'))).toEqual([]);
});
