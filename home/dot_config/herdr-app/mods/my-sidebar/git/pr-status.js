// Read-only PR discovery for each [machine, checkout]. This observer is separate
// from space rendering so frequent redraws never launch Git or GitHub commands.
import { exec, shared } from "herdr";
import { ISSUE_LINK_CONFIG } from "./issues.js";
import { github, GH } from "./github.js";
import { findStack } from "./stacks.js";
import { checksStatus } from "./checks.js";
import { prTurns, yourTurn } from "./turn.js";

export const PR_POLL_MS = 60000;
export const prPlaceKey = (machine, folder) => JSON.stringify([machine ?? null, folder]);

// Waiting on automation (running checks, the merge queue's spinner): the theme's working
// colour, the agents' spinner's, else GitHub's own amber ("attention").
const busyColor = (colors) => colors.working ?? (colors.is_dark === false ? "#9a6700" : "#d29922");

/**
 * A PR's icon, colour and label. The colour says whose move it is, people only: red when
 * it waits on me (`viewer`, my login), yellow on someone else, green on no one, queued or
 * set to auto-merge included. What automation it waits on (checks, the merge queue) is
 * the marker beside its number (pr-mark.js). Its hover card names who and says what's wrong.
 * Drafts stay grey either way; merged is purple. The whole colour convention is at the
 * top of views/pr-mark.js. Merged and closed win over draft and
 * check flags left over from when it was open.
 */
export function prAppearance(pr, colors, viewer = null) {
  if (pr.state === "MERGED") return { icon: "merged", color: colors.ansi5, label: "Merged" };
  if (pr.state === "CLOSED") return { icon: "closed", color: colors.dim, label: "Closed" };
  if (pr.isDraft) return { icon: "draft", color: colors.dim, label: "Draft" };
  const turns = viewer ? prTurns(pr, viewer) : [];
  // My move, unless all that's left is pressing merge: that reads as done (green).
  const mine = turns.some((turn) => turn.you && turn.reason !== "Merge");
  // Someone named owes a move (the author, a reviewer), not only checks or the queue.
  const theirs = !yourTurn(turns) && turns.some((turn) => turn.on.length > 0);
  // No one's move: green on my own PR, grey (step back) on someone else's.
  const author = pr.author?.login ?? "";
  const own = Boolean(viewer) && author.toLowerCase() === String(viewer).toLowerCase();
  const look = (icon, _color, label) => ({
    icon,
    color: mine ? colors.ansi1 : theirs ? colors.ansi3 : own || !viewer ? colors.ansi2 : colors.dim,
    label,
  });
  const queue = pr.mergeQueueEntry;
  if (queue) {
    const at = queue.position ? ` (#${queue.position})` : "";
    if (queue.state === "UNMERGEABLE") return look("merge-queue", colors.ansi2, "Failing in merge queue");
    return look("merge-queue", colors.ansi2, `Queued to merge${at}`);
  }
  // Failed checks, a cancelled run aside (git/checks.js).
  const { failed } = checksStatus(pr);
  if (pr.mergeStateStatus === "DIRTY") return look("pull-request", colors.ansi2, "Conflicts");
  if (failed) return look("pull-request", colors.ansi2, "Checks failed");
  if (pr.reviewDecision === "CHANGES_REQUESTED") return look("pull-request", colors.ansi2, "Changes requested");
  // Auto-merge looks like the queue: GitHub merges it once nothing above blocks it.
  if (pr.autoMergeRequest) return look("merge-queue", colors.ansi2, "Auto-merge enabled");
  // CLEAN is GitHub's own "mergeable now": an empty decision means no review is required.
  if (pr.mergeStateStatus === "CLEAN" && (pr.reviewDecision === "APPROVED" || !pr.reviewDecision))
    return look("pull-request", colors.ansi2, "Ready to merge");
  return look("pull-request", colors.ansi2, "Open");
}

/**
 * The marker beside a PR's number for its checks (git/checks.js): its own colour,
 * apart from the PR's, so a draft's checks read the same as anyone's. Null: none.
 */
export function checksAppearance(summary, colors) {
  if (!summary) return null;
  const look = {
    running: { icon: "dot", color: busyColor(colors) },
    queued: { icon: "clock", color: colors.dim },
    failed: { icon: "x", color: colors.ansi1 },
    passed: { icon: "check", color: colors.ansi2 },
  }[summary.state];
  return look ? { ...look, label: summary.text } : null;
}

/** Only github.com remotes are supported. Never pass an arbitrary remote URL to gh. */
export function githubRepository(url) {
  return /^(?:https?:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(
    url.trim(),
  )?.[1];
}

// A git read left unfinished by a closing copy (its task cancelled) is given up after this.
const BUSY_STALE_MS = 60000;

/**
 * One observer for every sidebar copy (`prStatus`: module code is shared by copies).
 * Git runs on the checkout's machine; GitHub is asked by the coordinator (github.js),
 * one GraphQL query covering every due checkout (see pr-query.js for why) together
 * with its other asks. Maps include the machine in their keys so remote paths cannot
 * collide. The PRs found are kept in shared state (gh.prs), so a restart shows them
 * at once while it asks again.
 */
export class PRStatusObserver {
  constructor() {
    this.places = new Map(); // Current checkout snapshots, replaced on refresh.
    this.checked = new Map(); // Checkout key -> last attempt time and branch.
    this.entries = new Map(); // Checkout key -> last published PRs or error.
    this.repositories = new Map(); // Checkout key -> its GitHub repositories (owner/name).
    this.issues = new Map(); // Checkout key -> issues linked to its branch ("owner/repo#N", git/issues.js).
    this.stacks = new Map(); // Checkout key -> its branch's gh stack (git/stacks.js), or null.
    this.loaded = false;
    this.busyAt = 0;
  }

  /** My GitHub login, from the coordinator's last query. */
  get viewer() {
    return github.viewer;
  }

  // The PRs the last run found. Each still shows only while its branch is checked out.
  load() {
    if (this.loaded) return;
    this.loaded = true;
    for (const [key, entry] of Object.entries(shared(GH.prs)?.data ?? {}))
      if (entry && Array.isArray(entry.prs)) this.entries.set(key, entry);
  }

  save() {
    github.write(GH.prs, { data: Object.fromEntries(this.entries) });
  }

  refresh(places, cx) {
    this.load();
    this.places = new Map(
      places
        .filter((place) => place.folder)
        .map((place) => [prPlaceKey(place.machine, place.folder), place]),
    );
    for (const key of this.entries.keys()) if (!this.places.has(key)) this.entries.delete(key);
    for (const key of this.checked.keys()) if (!this.places.has(key)) this.checked.delete(key);
    for (const key of this.repositories.keys()) if (!this.places.has(key)) this.repositories.delete(key);
    for (const key of this.issues.keys()) if (!this.places.has(key)) this.issues.delete(key);
    for (const key of this.stacks.keys()) if (!this.places.has(key)) this.stacks.delete(key);
    if ((this.busyAt && Date.now() - this.busyAt < BUSY_STALE_MS) || github.paused()) return;

    const due = [...this.places].filter(([key, place]) => {
      const last = this.checked.get(key);
      return !last || last.branch !== place.branch || Date.now() - last.at >= PR_POLL_MS;
    });
    // checkNew runs frequently. Do not spawn tasks or redraw when nothing is due.
    if (!due.length) return;
    const mine = (this.busyAt = Date.now());
    cx.spawn(async (cx) => {
      try {
        const asks = [];
        for (const [key, place] of due) {
          if (!this.isCurrent(key, place)) continue;
          this.checked.set(key, { at: Date.now(), branch: place.branch });
          try {
            const target = await this.target(place, key);
            // Which repositories each checkout holds, for making review worktrees.
            this.repositories.set(key, target ? (target.repositories ?? [target.repository]) : []);
            const stack = this.stacks.get(key);
            // The stack's PRs by number, asked in the same query: its rows need their state.
            const layers = stack ? stack.branches.filter((b) => b.number) : [];
            const targets = [
              ...(target ? [target] : []),
              ...layers.map((b) => ({ repository: stack.repository, number: b.number })),
            ];
            if (targets.length) asks.push({ key, place, target, stack, layers, targets });
            else this.publish(key, place, { prs: [] });
          } catch (error) {
            this.publish(key, place, { error: error.message });
          }
        }
        // The coordinator's next tick sends these with whatever else is due.
        github.queuePRs(
          asks.flatMap((a) => a.targets),
          (results) => {
            let at = 0;
            for (const a of asks) {
              const mine = results.slice(at, at + a.targets.length);
              at += a.targets.length;
              const own = a.target ? mine.shift() : { prs: [] };
              this.publish(a.key, a.place, { ...own, stack: a.stack && withPRs(a.stack, a.layers, mine) });
            }
            this.save();
          },
        );
        this.save();
        cx.notify();
      } finally {
        if (this.busyAt === mine) this.busyAt = 0;
      }
    });
  }

  /** Asks again for every checkout on the next refresh: a link changed. */
  recheck() {
    this.checked.clear();
  }

  // A lookup may finish after navigation or a branch switch. Publish only if
  // the caller's checkout snapshot still describes a tracked space.
  isCurrent(key, place) {
    return this.places.has(key) && this.places.get(key).branch === place.branch;
  }

  publish(key, place, { prs, error, stack = null }) {
    if (!this.isCurrent(key, place)) return;
    if (!error) return this.entries.set(key, { prs, branch: place.branch, stack, updated: Date.now() });
    const previous = this.entries.get(key);
    // Retain last-good status on a network error, but never carry a
    // previous branch's PR across a branch switch.
    const same = previous?.branch === place.branch;
    this.entries.set(key, {
      prs: same ? previous.prs : [],
      branch: place.branch,
      stack: stack ?? (same ? (previous.stack ?? null) : null),
      error,
      updated: previous?.updated,
    });
  }

  /**
   * What to ask GitHub for this checkout, from its git: a bound PR, its branch's PRs, or
   * nothing. Also notes the issues linked to its branch under `key`.
   */
  async target(place, key) {
    const git = (args) =>
      exec("git", ["--no-optional-locks", ...args], { cwd: place.folder, on: place.machine });
    const head = await git(["symbolic-ref", "--quiet", "--short", "HEAD"]);
    if (head.code !== 0) {
      if (head.code === 1 || /not a git repository/i.test(head.stderr ?? "")) return null;
      throw new Error("Cannot read checkout branch");
    }
    const branch = head.stdout.trim();
    this.stacks.set(key, await this.readStack(place, branch));
    const links = await git(["config", "--get-all", `branch.${branch}.${ISSUE_LINK_CONFIG}`]);
    if (links.code === 0 || links.code === 1)
      this.issues.set(key, (links.stdout ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean));
    // Explicit worktree bindings survive local branch renames and take
    // precedence over guessing a PR from matching head branch names.
    const association = await git(["config", "--get", `branch.${branch}.herdr-pr`]);
    if (association.code !== 0 && association.code !== 1)
      throw new Error("Cannot read PR association");
    const binding = /^([\w.-]+\/[\w.-]+)#([1-9][0-9]*)$/.exec(association.stdout?.trim() ?? "");
    if (binding) return { repository: binding[1], number: Number(binding[2]) };

    // One call for every remote's URL, instead of `git remote` then one per remote.
    const remotes = await git(["config", "--get-regexp", "^remote\\..*\\.url$"]);
    if (remotes.code !== 0 && remotes.code !== 1) throw new Error("Cannot read Git remotes");
    const repositories = new Set();
    for (const line of (remotes.stdout ?? "").split(/\r?\n/)) {
      const repository = githubRepository(line.replace(/^\S+\s+/, ""));
      if (repository) repositories.add(repository);
    }
    return repositories.size ? { repositories: [...repositories], branch } : null;
  }

  /**
   * The gh stack holding this branch, from the repository's gh-stack file, or null.
   * Never throws: a missing or unreadable file only means no stack rows.
   */
  async readStack(place, branch) {
    const common = await exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], {
      cwd: place.folder,
      on: place.machine,
    }).catch(() => null);
    if (common?.code !== 0) return null;
    const file = await exec("cat", [`${common.stdout.trim()}/gh-stack`], { on: place.machine }).catch(() => null);
    return file?.code === 0 ? findStack(file.stdout, branch) : null;
  }
}

/** A stack with each layer's PR from its lookup; a failed lookup keeps the PR unknown. */
function withPRs(stack, layers, results) {
  const found = new Map(layers.map((b, i) => [b.branch, results[i]?.prs?.[0] ?? null]));
  return { ...stack, branches: stack.branches.map((b) => ({ ...b, pr: found.get(b.branch) ?? null })) };
}

export const prStatus = new PRStatusObserver();
