// Lists, links and unlinks the GitHub issues a checkout's branch works on, for agents
// (Micro) and scripts. The links are the My Sidebar mod's: branch.<b>.herdr-issue in
// the repository's git config, one "owner/repo#N" per value (mods/my-sidebar/git/
// issues.js), which the space menu's "Link issues…" also writes. The sidebar shows a
// linked issue's space in its Tasks tab and the issue in the Issues panel. After a
// change this asks Herdr to read the links again (`herdr-app do my-sidebar.issues-changed`);
// without Herdr, it notices within a minute.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const USAGE = `usage: my-sidebar-issues [--space SPACE | -C DIR] <command>
       my-sidebar-issues spaces [--json]

  list                   the issues linked to the checkout's branch (the default)
  link <issue>...        link these issues to the branch
  unlink <issue>...      unlink them
  spaces                 every space: its checkout, branch and issues (linked, or
                         closed by its PR), as the sidebar has them

SPACE is a space's ID or name (from \`spaces\` or \`herdr-app ls\`): the checkout
the sidebar reads for it, which can differ from the space's own folder in
\`herdr-app ls\`, so prefer --space for a space. DIR is a checkout (default: the
current directory). Links belong to the branch, so a space whose checkout is on
its repository's main branch links issues to main. An issue is 123, #123,
owner/repo#123 or an issue URL; a bare number is in the checkout's GitHub
repository (origin's). link checks each one is an issue on GitHub, not a PR.
A space can work on several issues. Issues its PR closes ("Closes #123") count
without a link.`;

export const CONFIG = 'herdr-issue';

/** "owner/repo#12" from 12, #12, owner/repo#12 or an issue URL; null otherwise. Same as the mod's. */
export function parseIssueRef(text: string, repository: string | null): string | null {
  const s = String(text ?? '').trim();
  const url = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/issues\/([1-9]\d*)\/?(?:[?#].*)?$/.exec(s);
  if (url) return `${url[1]}#${url[2]}`;
  const full = /^([\w.-]+\/[\w.-]+)#([1-9]\d*)$/.exec(s);
  if (full) return `${full[1]}#${full[2]}`;
  const bare = /^#?([1-9]\d*)$/.exec(s);
  return bare && repository ? `${repository}#${bare[1]}` : null;
}

/** owner/name from a github.com remote URL, as the mod reads them. */
export function githubRepository(url: string): string | null {
  return (
    /^(?:https?:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(url.trim())?.[1] ??
    null
  );
}

/** origin's GitHub repository, else the first remote's, from `git config --get-regexp remote.*.url`. */
export function checkoutRepository(remotes: string): string | null {
  const found = remotes
    .split(/\r?\n/)
    .map((line) => [line.split(/\s+/)[0], githubRepository(line.replace(/^\S+\s+/, ''))] as const)
    .filter(([, repository]) => repository);
  return (found.find(([name]) => name === 'remote.origin.url') ?? found[0])?.[1] ?? null;
}

function run(cmd: string, args: string[], cwd: string) {
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8' });
  return { code: r.status ?? 1, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}

function fail(message: string): never {
  console.error(`my-sidebar-issues: ${message}`);
  process.exit(1);
}

export type SpaceCheckout = {
  space: string;
  name: string;
  folder: string;
  machine: string | null;
  branch: string | null;
  linked: string[];
  closed: { ref: string; pr: number }[];
};
type SpacesFile = { updated: string; spaces: SpaceCheckout[] };

const spacesFile = () =>
  join(process.env.HERDR_APP_HOME || join(homedir(), '.config/herdr-app'), 'data/my-sidebar/spaces.json');

function readSpaces(): SpacesFile {
  try {
    return JSON.parse(readFileSync(spacesFile(), 'utf8'));
  } catch {
    fail(`no space list at ${spacesFile()}: is Herdr running with the my-sidebar mod, and Pull request status on?`);
  }
}

/** The space by ID, else by name (ignoring case). Throws when none or several match. */
export function findSpace(spaces: SpaceCheckout[], wanted: string): SpaceCheckout {
  const byId = spaces.find((s) => s.space === wanted);
  if (byId) return byId;
  const named = spaces.filter((s) => s.name.toLowerCase() === wanted.toLowerCase());
  if (named.length === 1) return named[0];
  throw new Error(named.length ? `several spaces are named "${wanted}"; use its ID` : `no space "${wanted}"`);
}

export function formatSpaces(spaces: SpaceCheckout[]): string {
  return spaces
    .map((s) => {
      const where = `${s.machine ? `${s.machine}:` : ''}${s.folder}${s.branch ? ` (${s.branch})` : ''}`;
      const linked = new Set(s.linked.map((l) => l.toLowerCase()));
      const closed = s.closed.filter((c) => !linked.has(c.ref.toLowerCase())).map((c) => `${c.ref} (closed by PR #${c.pr})`);
      const issues = [...s.linked, ...closed];
      return `${s.name}\t${s.space}\n\t${where}\n\tissues: ${issues.length ? issues.join(', ') : 'none'}`;
    })
    .join('\n');
}

function main(argv: string[]) {
  let dir = process.cwd();
  const args = [...argv];
  if (args.some((a) => a === '-h' || a === '--help')) return console.log(USAGE);
  if (args[0] === 'spaces') {
    const file = readSpaces();
    if (args.slice(1).some((a) => a !== '--json')) fail('spaces takes only --json');
    return console.log(args.includes('--json') ? JSON.stringify(file, null, 2) : `${formatSpaces(file.spaces)}\n\nAs of ${file.updated}.`);
  }
  if (args[0] === '-C') {
    if (!args[1]) fail('-C needs a directory');
    dir = args[1];
    args.splice(0, 2);
  } else if (args[0] === '--space') {
    if (!args[1]) fail('--space needs a space ID or name');
    let space: SpaceCheckout;
    try {
      space = findSpace(readSpaces().spaces, args[1]);
    } catch (e) {
      fail((e as Error).message);
    }
    if (space.machine) fail(`"${space.name}" is on ${space.machine}; run this there with -C ${space.folder}`);
    dir = space.folder;
    args.splice(0, 2);
  }
  const [command = 'list', ...refs] = args;
  if (!['list', 'link', 'unlink'].includes(command) || (command === 'list') !== !refs.length) {
    console.error(USAGE);
    process.exit(2);
  }
  const git = (...a: string[]) => run('git', a, dir);
  const head = git('symbolic-ref', '--quiet', '--short', 'HEAD');
  if (head.code !== 0) fail(`${dir} isn't a checkout on a branch`);
  const branch = head.stdout.trim();
  const key = `branch.${branch}.${CONFIG}`;
  const linked = () => git('config', '--get-all', key).stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

  if (command === 'list') {
    const issues = linked();
    console.log(issues.length ? issues.join('\n') : `No issue is linked to ${branch}.`);
    return;
  }

  const repository = checkoutRepository(git('config', '--get-regexp', '^remote\\..*\\.url$').stdout);
  const wanted = refs.map((text) => parseIssueRef(text, repository) ?? fail(`not an issue: ${text}`));
  for (const ref of wanted) {
    const same = linked().filter((i) => i.toLowerCase() === ref.toLowerCase());
    if (command === 'unlink') {
      if (!same.length) console.log(`${ref} wasn't linked`);
      for (const value of same) git('config', '--unset-all', '--fixed-value', key, value);
      if (same.length) console.log(`Unlinked ${ref} from ${branch}`);
      continue;
    }
    if (same.length) {
      console.log(`${ref} is already linked to ${branch}`);
      continue;
    }
    const [, repo, n] = /^(.+)#(\d+)$/.exec(ref)!;
    const found = run('gh', ['api', `repos/${repo}/issues/${n}`, '--jq', '[.title, (.pull_request != null)] | @tsv'], dir);
    if (found.code !== 0) fail(`no issue ${ref} on GitHub (${found.stderr.trim() || 'gh failed'})`);
    const [title, isPR] = found.stdout.trim().split('\t');
    if (isPR === 'true') fail(`${ref} is a pull request, not an issue`);
    if (git('config', '--add', key, ref).code !== 0) fail(`couldn't write ${key}`);
    console.log(`Linked ${ref} to ${branch}: ${title}`);
  }
  // Tell the sidebar at once; it notices within a minute anyway.
  run('herdr-app', ['do', 'my-sidebar.issues-changed'], dir);
}

if (import.meta.main) main(process.argv.slice(2));
