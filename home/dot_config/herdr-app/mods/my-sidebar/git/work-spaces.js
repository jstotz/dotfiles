// My tasks on GitHub (PRs I review, issues assigned to me) and the spaces made for
// them. The sidebar owns both: it polls (GitHubSearch) and runs the jobs the Tasks
// tab's Start queues (runSpaceJobs). Jobs live in shared state, so every copy of the
// tab sees them. A job keeps its task (`item`) and its kind:
//
//   review  `wt -C <checkout> switch pr:<N>` (Worktrunk, so the repository's hooks run),
//           the branch bound to its PR (branch.<b>.herdr-pr, which pr-status.js reads,
//           so a fork's renamed branch still counts), a space in "Reviews", Claude
//           with review-prompt.md
//   issue   `wt switch --create <login-N-slug>` from the default branch (or the branch,
//           when it's there already), the issue linked to it (branch.<b>.herdr-issue,
//           git/issues.js), a space in "In Design", Claude with issue-prompt.md
import { exec, shared, setShared, spaces, run, notify, readTextFile, appHome } from "herdr";
import { spaceGroups } from "./groups.js";
import { spaceName, fillPrompt } from "./reviews.js";
import { linkIssue } from "./issue-links.js";

export const TASK_POLL_MS = 120000;
const JOBS = "my-sidebar.space-jobs";
// A made space stays a job until the sidebar sees its PR or issue, or this long.
const SETTLE_MS = 120000;

const KINDS = {
  review: { group: "Reviews", tab: "review", prompt: "review-prompt.md", fallback: "Review {{url}}." },
  issue: { group: "In Design", tab: "plan", prompt: "issue-prompt.md", fallback: "Plan the work for {{url}}." },
};

/** One GitHub GraphQL search, asked at most every TASK_POLL_MS unless forced. */
export class GitHubSearch {
  constructor(query, read, what) {
    this.query = query;
    this.read = read; // the answer -> the list; throws GitHub's error
    this.what = what; // for the log
    this.list = null; // null until the first answer
    this.error = null;
    this.at = 0;
  }

  /** Asks GitHub again when the last answer is old enough; returns at once. */
  refresh(cx, force = false) {
    if (this.busy || (!force && Date.now() - this.at < TASK_POLL_MS)) return;
    this.busy = true;
    this.at = Date.now();
    cx.spawn(async (cx) => {
      try {
        const r = await exec("gh", ["api", "graphql", "-f", `query=${this.query}`]);
        let response;
        try {
          response = JSON.parse(r.stdout);
        } catch {
          throw new Error((r.stderr || "GitHub unavailable; check gh auth login").trim());
        }
        this.list = this.read(response);
        this.error = null;
      } catch (e) {
        this.error = String(e.message ?? e);
        console.warn(`my-sidebar ${this.what}: ${this.error}`);
      } finally {
        this.busy = false;
        cx.notify();
      }
    });
  }
}

export const spaceJobs = () => shared(JOBS) ?? {};

/** Queue spaces for these tasks (each with its kind and checkout), in one write. */
export function requestSpaces(list) {
  const jobs = { ...spaceJobs() };
  for (const item of list) if (item.checkout && !jobs[item.id]) jobs[item.id] = { kind: item.kind, item, state: "queued" };
  setShared(JOBS, jobs);
}

function update(id, job) {
  const { [id]: _, ...rest } = spaceJobs();
  setShared(JOBS, job ? { ...rest, [id]: job } : rest);
}

async function worktree(kind, item, folder, on) {
  let target = ["switch", `pr:${item.number}`];
  if (kind === "issue") {
    const there = await exec("git", ["rev-parse", "--verify", "--quiet", `refs/heads/${item.branch}`], { cwd: folder, on });
    target = there.code === 0 ? ["switch", item.branch] : ["switch", "--create", item.branch];
  }
  const r = await exec("wt", ["-C", folder, ...target, "--no-cd", "--format", "json"], { on, timeout: 600000 });
  if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim().split("\n").slice(-6).join("\n") || `wt exited ${r.code}`);
  const made = JSON.parse(r.stdout.trim().split("\n").pop());
  if (!made.path) throw new Error("wt didn't say where the worktree is");
  return made;
}

async function make(kind, item, cx) {
  const how = KINDS[kind];
  const { folder, machine } = item.checkout;
  const on = machine ?? undefined;
  const made = await worktree(kind, item, folder, on);
  const branch = made.branch ?? item.branch;
  const ref = `${item.repository}#${item.number}`;
  if (made.branch && kind === "review") await exec("git", ["config", `branch.${made.branch}.herdr-pr`, ref], { cwd: made.path, on });
  if (kind === "issue") await linkIssue(made.path, on, ref, true);

  const template = (await readTextFile(`${appHome()}/mods/my-sidebar/${how.prompt}`)) ?? how.fallback;
  const before = new Set(spaces().map((s) => s.id));
  run("space.new", {
    name: spaceName(item),
    folder: made.path,
    tab: how.tab,
    argv: ["claude"],
    task: fillPrompt(template, { ...item, branch }),
    focus: false,
    ...(machine ? { machine } : {}),
  });
  // The new space's id, to put it in the group: the new one at that folder.
  for (let i = 0; i < 40; i++) {
    const added = spaces().find((s) => !before.has(s.id) && s.folder === made.path);
    if (added) {
      await spaceGroups.assign(added.id, how.group, cx);
      return;
    }
    await cx.sleep(100);
  }
}

let busy = false;
/** Task id -> why its last job failed, for my-sidebar-tasks' `start` (git/start.js). */
export const jobErrors = new Map();

/**
 * The sidebar calls this on its timer with the tasks its spaces hold (a Set of PR and
 * issue ids). Makes one queued space at a time: worktrees of one repo share its git lock.
 */
export function runSpaceJobs(tracked, cx) {
  const jobs = Object.entries(spaceJobs());
  if (!jobs.length || busy) return;
  for (const [id, job] of jobs) {
    if (job.state === "made" && (tracked.has(id) || Date.now() - job.at > SETTLE_MS)) update(id, null);
    // Running while nothing runs: the mod reloaded mid-job. Drop it; if no space
    // came of it, the task is listed again.
    if (job.state === "running") update(id, null);
  }
  const next = jobs.find(([, job]) => job.state === "queued");
  if (!next) return;
  const [id, job] = next;
  busy = true;
  update(id, { ...job, state: "running" });
  cx.spawn(async (cx) => {
    try {
      await make(job.kind, job.item, cx);
      jobErrors.delete(id);
      update(id, { ...job, state: "made", at: Date.now() });
    } catch (e) {
      jobErrors.set(id, String(e.message ?? e));
      notify({ title: `Couldn't make a space for #${job.item.number}`, body: String(e.message ?? e), level: "error" });
      update(id, null);
    } finally {
      busy = false;
      cx.notify();
    }
  });
}
