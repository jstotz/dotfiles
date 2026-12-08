// My tasks on GitHub as the My Sidebar mod's Tasks tab has them (review requests,
// assigned issues, PRs I reviewed), and Start for any PR or issue link, for agents
// (Micro) and scripts. The mod does the work: it writes the list to
// <app home>/data/my-sidebar/tasks.json, and `start` hands it each link through
// `herdr-app do my-sidebar.start-task:<id>:<link>` (mods/my-sidebar/git/start.js),
// then follows <app home>/data/my-sidebar/start-results.json until the space is up.
// So a space started here is the same as one from the Start button: a worktree
// through Worktrunk (the PR's branch, or a new branch for an issue), a space in the
// Reviews or In Design group, and Claude with the review or issue prompt.
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const USAGE = `usage: my-sidebar-tasks <command>

  list [--json]               my tasks: PRs asking for my review, issues assigned
                              to me and PRs I reviewed, each with its space if any
  start [--no-wait] [--instructions <text>] <link>...
                              make a space for each PR or issue, as the Tasks
                              tab's Start does; --instructions adds my words
                              under the prompt, as Start with instructions… does

A link is a GitHub PR or issue URL, or owner/repo#N; it needn't be in the list.
A PR gets a worktree of its branch and Claude mapping it for your review; an
issue gets a new branch and Claude planning it with you. The worktree is made
from a checkout of the repository that some open space has. start waits until
each space is up (Worktrunk's setup hooks can take minutes); --no-wait returns
once they're queued.`;

type Task = {
  id: string;
  kind: 'review' | 'issue';
  section: string;
  repository: string;
  number: number;
  title: string;
  url: string;
  author: string;
  review?: string | null;
  labels?: string[];
  space: string | null;
  spaceName: string | null;
  starting: boolean;
  startable: boolean;
};
export type TasksFile = { updated: string; error: string | null; tasks: Task[] };
export type Result = {
  state: 'resolving' | 'queued' | 'starting' | 'made' | 'exists' | 'failed';
  link: string;
  title?: string;
  kind?: string;
  space?: string | null;
  name?: string;
  error?: string;
};

const data = (file: string) =>
  join(process.env.HERDR_APP_HOME || join(homedir(), '.config/herdr-app'), 'data/my-sidebar', file);

const SECTION: Record<string, string> = {
  requested: 'Review requested',
  assigned: 'Assigned issue',
  reviewed: 'Reviewed',
};

export function format(file: TasksFile): string {
  if (!file.tasks.length) return `No tasks (as of ${file.updated}).${file.error ? `\nGitHub: ${file.error}` : ''}`;
  const lines = file.tasks.map((t) => {
    const where = t.space ? `space ${t.space} "${t.spaceName ?? ''}"` : t.starting ? 'space starting' : t.startable ? 'no space' : 'no space; no open checkout to start from';
    const extra = [t.kind === 'review' ? `by ${t.author}` : '', t.review ? t.review.toLowerCase().replace(/_/g, ' ') : '']
      .filter(Boolean)
      .join(', ');
    return `${SECTION[t.section] ?? t.section}\t${t.repository}#${t.number} ${t.title}${extra ? ` (${extra})` : ''}\n\t${where}\t${t.url}`;
  });
  return `${lines.join('\n')}\n\nAs of ${file.updated}.${file.error ? ` GitHub: ${file.error}` : ''}`;
}

export function describe(r: Result): string {
  const what = r.title ? `${r.link} (${r.title})` : r.link;
  if (r.state === 'made') return `Started ${what}: space ${r.space ?? '(id unknown)'} "${r.name ?? ''}"`;
  if (r.state === 'exists') return `${what} already has space ${r.space} "${r.name ?? ''}"`;
  if (r.state === 'failed') return `Couldn't start ${what}: ${r.error}`;
  return `${what}: ${r.state}`;
}

function readJSON<T>(file: string): T | null {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

async function start(links: string[], wait: boolean, instructions: string) {
  const encoded = instructions.trim() ? `+${encodeURIComponent(instructions.trim())}` : '';
  const ids = links.map((link) => {
    const id = randomUUID().slice(0, 8);
    const sent = spawnSync('herdr-app', ['do', `my-sidebar.start-task:${id}${encoded}:${link}`], { encoding: 'utf8' });
    if (sent.status !== 0) {
      console.error(`my-sidebar-tasks: herdr-app didn't take ${link}: ${(sent.stderr || sent.stdout).trim()}`);
      process.exit(1);
    }
    return id;
  });
  const settled = (r?: Result) => Boolean(r && (['made', 'exists', 'failed'].includes(r.state) || (!wait && r.state !== 'resolving')));
  const seen: Record<string, string> = {};
  const deadline = Date.now() + (wait ? 30 : 1) * 60000;
  let failed = false;
  for (;;) {
    const results = readJSON<Record<string, Result>>(data('start-results.json')) ?? {};
    for (const id of ids) {
      const r = results[id];
      if (!r || seen[id] === r.state) continue;
      seen[id] = r.state;
      if (r.state === 'failed') failed = true;
      console.log(describe(r));
    }
    if (ids.every((id) => settled(results[id]))) break;
    if (Date.now() > deadline) {
      console.error(
        Object.keys(seen).length
          ? 'my-sidebar-tasks: still not done; the space may yet appear (see the Tasks tab).'
          : 'my-sidebar-tasks: no answer from Herdr: is it running with the my-sidebar mod, and Pull request status on?',
      );
      process.exit(1);
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  if (failed) process.exit(1);
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const [command, ...rest] = args;
  if (!command || args.includes('-h') || args.includes('--help')) {
    console.log(USAGE);
    process.exit(command ? 0 : 2);
  }
  if (command === 'list' && rest.every((a) => a === '--json')) {
    const file = readJSON<TasksFile>(data('tasks.json'));
    if (!file) {
      console.error(`No task list at ${data('tasks.json')}: is Herdr running with the my-sidebar mod?`);
      process.exit(1);
    }
    console.log(rest.includes('--json') ? JSON.stringify(file, null, 2) : format(file));
  } else if (command === 'start') {
    const wait = !rest.includes('--no-wait');
    const at = rest.indexOf('--instructions');
    const instructions = at >= 0 ? (rest[at + 1] ?? '') : '';
    const links = rest.filter((a, i) => a !== '--no-wait' && (at < 0 || (i !== at && i !== at + 1)));
    if (!links.length || (at >= 0 && !instructions.trim())) {
      console.error(USAGE);
      process.exit(2);
    }
    await start(links, wait, instructions);
  } else {
    console.error(USAGE);
    process.exit(2);
  }
}
