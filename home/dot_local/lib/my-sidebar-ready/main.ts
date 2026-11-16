// Lists the Herdr spaces that are ready to archive, for agents (Micro) and scripts.
// The My Sidebar mod decides (mods/my-sidebar/git/ready.js: a worktree whose PRs are
// all merged, or someone else's that I approved, with no agent working or blocked)
// and writes the list to <app home>/data/my-sidebar/ready.json whenever it changes.
// Archiving stays a person's choice: `herdr-app do my-sidebar.archive-ready` opens
// the sidebar's list to pick from.
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export type Ready = {
  space: string;
  name: string;
  folder: string;
  machine: string | null;
  reason: string;
  warnings: string[];
  prs: { repository: string; number: number; title: string; url: string; state: string }[];
};
export type ReadyFile = { updated: string; spaces: Ready[] };

const USAGE = `usage: my-sidebar-ready [--json]

Lists the Herdr spaces ready to archive: worktrees whose PRs are all merged, or
someone else's PR you approved, with no agent working or blocked. --json prints
the list as the sidebar wrote it. To archive, open the sidebar's list to pick
from: herdr-app do my-sidebar.archive-ready`;

export const readyFile = () =>
  join(process.env.HERDR_APP_HOME || join(homedir(), '.config/herdr-app'), 'data/my-sidebar/ready.json');

export function format(data: ReadyFile): string {
  if (!data.spaces.length) return `No space is ready to archive (as of ${data.updated}).`;
  const lines = data.spaces.map((r) => {
    const where = r.machine ? `${r.machine}:${r.folder}` : r.folder;
    const warn = r.warnings.length ? `  (would lose ${r.warnings.join(' and ')})` : '';
    return `${r.name}\t${r.reason}${warn}\n\t${where}`;
  });
  return `${lines.join('\n')}\n\nAs of ${data.updated}. To archive: herdr-app do my-sidebar.archive-ready`;
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  if (args.some((a) => a === '-h' || a === '--help')) {
    console.log(USAGE);
    process.exit(0);
  }
  if (args.some((a) => a !== '--json')) {
    console.error(USAGE);
    process.exit(2);
  }
  let data: ReadyFile;
  try {
    data = JSON.parse(readFileSync(readyFile(), 'utf8'));
  } catch {
    console.error(`No ready list at ${readyFile()}: is Herdr running with the my-sidebar mod?`);
    process.exit(1);
  }
  console.log(args.includes('--json') ? JSON.stringify(data, null, 2) : format(data));
}
