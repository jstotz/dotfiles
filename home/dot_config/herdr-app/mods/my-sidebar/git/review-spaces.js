// The PRs I review, from GitHub, and spaces made for them. The sidebar owns both: it
// polls (ReviewRequests) and runs the jobs the Reviews tab's Start queues
// (runReviewSpaces). Jobs live in shared state, so every copy of the tab sees them.
//
// A job: `wt -C <checkout> switch pr:<N> --no-cd --format json` (Worktrunk, so the
// repository's hooks run), the new branch bound to its PR (branch.<b>.herdr-pr, which
// pr-status.js reads, so a fork's renamed branch still counts as the PR's), then a
// space at the worktree in the "Reviews" group, running Claude with review-prompt.md.
import { exec, shared, setShared, spaces, run, notify, readTextFile, appHome } from "herdr";
import { spaceGroups } from "./groups.js";
import { REVIEW_QUERY, readReviewResponse, spaceName, fillPrompt } from "./reviews.js";

export const REVIEW_POLL_MS = 120000;
export const REVIEW_GROUP = "Reviews";
const JOBS = "my-sidebar.review-jobs";
// A made space stays a job until the sidebar sees its PR, or this long.
const SETTLE_MS = 120000;

export class ReviewRequests {
  constructor() {
    this.list = null; // null until the first answer
    this.error = null;
    this.at = 0;
  }

  /** Asks GitHub again when the last answer is old enough; returns at once. */
  refresh(cx, force = false) {
    if (this.busy || (!force && Date.now() - this.at < REVIEW_POLL_MS)) return;
    this.busy = true;
    this.at = Date.now();
    cx.spawn(async (cx) => {
      try {
        const r = await exec("gh", ["api", "graphql", "-f", `query=${REVIEW_QUERY}`]);
        let response;
        try {
          response = JSON.parse(r.stdout);
        } catch {
          throw new Error((r.stderr || "GitHub unavailable; check gh auth login").trim());
        }
        this.list = readReviewResponse(response);
        this.error = null;
      } catch (e) {
        this.error = String(e.message ?? e);
        console.warn(`my-sidebar review requests: ${this.error}`);
      } finally {
        this.busy = false;
        cx.notify();
      }
    });
  }
}

export const reviewJobs = () => shared(JOBS) ?? {};

/** Queue spaces for these PRs (each with its checkout), in one write. */
export function requestReviewSpaces(list) {
  const jobs = { ...reviewJobs() };
  for (const pr of list) if (pr.checkout && !jobs[pr.id]) jobs[pr.id] = { pr, state: "queued" };
  setShared(JOBS, jobs);
}

function update(id, job) {
  const { [id]: _, ...rest } = reviewJobs();
  setShared(JOBS, job ? { ...rest, [id]: job } : rest);
}

async function make(id, pr, cx) {
  const { folder, machine } = pr.checkout;
  const on = machine ?? undefined;
  const r = await exec("wt", ["-C", folder, "switch", `pr:${pr.number}`, "--no-cd", "--format", "json"], {
    on,
    timeout: 600000,
  });
  if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim().split("\n").slice(-6).join("\n") || `wt exited ${r.code}`);
  const made = JSON.parse(r.stdout.trim().split("\n").pop());
  if (!made.path) throw new Error("wt didn't say where the worktree is");
  if (made.branch)
    await exec("git", ["config", `branch.${made.branch}.herdr-pr`, `${pr.repository}#${pr.number}`], { cwd: made.path, on });

  const template = (await readTextFile(`${appHome()}/mods/my-sidebar/review-prompt.md`)) ?? "Review {{url}}.";
  const before = new Set(spaces().map((s) => s.id));
  run("space.new", {
    name: spaceName(pr),
    folder: made.path,
    tab: "review",
    argv: ["claude"],
    task: fillPrompt(template, { ...pr, branch: made.branch ?? pr.branch }),
    focus: false,
    ...(machine ? { machine } : {}),
  });
  // The new space's id, to put it in the group: the new one at that folder.
  for (let i = 0; i < 40; i++) {
    const added = spaces().find((s) => !before.has(s.id) && s.folder === made.path);
    if (added) {
      await spaceGroups.assign(added.id, REVIEW_GROUP, cx);
      return;
    }
    await cx.sleep(100);
  }
}

let busy = false;

/**
 * The sidebar calls this on its timer with the PRs its spaces track (a Set of prId).
 * Makes one queued space at a time: worktrees of one repo share its git lock.
 */
export function runReviewSpaces(tracked, cx) {
  const jobs = Object.entries(reviewJobs());
  if (!jobs.length || busy) return;
  for (const [id, job] of jobs) {
    if (job.state === "made" && (tracked.has(id) || Date.now() - job.at > SETTLE_MS)) update(id, null);
    // Running while nothing runs: the mod reloaded mid-job. Drop it; if no space
    // came of it, the PR is listed again.
    if (job.state === "running") update(id, null);
  }
  const next = jobs.find(([, job]) => job.state === "queued");
  if (!next) return;
  const [id, job] = next;
  busy = true;
  update(id, { ...job, state: "running" });
  cx.spawn(async (cx) => {
    try {
      await make(id, job.pr, cx);
      update(id, { ...job, state: "made", at: Date.now() });
    } catch (e) {
      notify({ title: `Couldn't make a space for #${job.pr.number}`, body: String(e.message ?? e), level: "error" });
      update(id, null);
    } finally {
      busy = false;
      cx.notify();
    }
  });
}
