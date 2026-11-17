// Read-only PR discovery for each [machine, checkout]. This observer is separate
// from space rendering so frequent redraws never launch Git or GitHub commands.
import { exec } from "herdr";
import { buildPRQuery, readPRResponse } from "./pr-query.js";
import { ISSUE_LINK_CONFIG } from "./issues.js";

export const PR_POLL_MS = 60000;
export const prPlaceKey = (machine, folder) => JSON.stringify([machine ?? null, folder]);

/** Terminal PR states win over draft/CI flags left over from when it was open. */
export function prAppearance(pr, colors) {
  if (pr.state === "MERGED") return { icon: "merged", color: colors.ansi5, label: "Merged" };
  if (pr.state === "CLOSED") return { icon: "closed", color: colors.ansi1, label: "Closed" };
  if (pr.isDraft) return { icon: "draft", color: colors.dim, label: "Draft" };
  // GitHub's rollup folds timed-out, cancelled and action-required runs into FAILURE.
  const failed = pr.checks === "FAILURE" || pr.checks === "ERROR";
  const open = (color, label, ready = false) => ({ icon: "pull-request", color, label, ready });
  if (pr.mergeStateStatus === "DIRTY") return open(colors.ansi1, "Conflicts");
  if (failed) return open(colors.ansi1, "Checks failed");
  if (pr.reviewDecision === "CHANGES_REQUESTED") return open(colors.ansi3, "Changes requested");
  // CLEAN is GitHub's own "mergeable now": an empty decision means no review is required.
  if (pr.mergeStateStatus === "CLEAN" && (pr.reviewDecision === "APPROVED" || !pr.reviewDecision))
    return open(colors.ansi2, "Ready to merge", true);
  return open(colors.ansi2, "Open");
}

/** Only github.com remotes are supported. Never pass an arbitrary remote URL to gh. */
export function githubRepository(url) {
  return /^(?:https?:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(
    url.trim(),
  )?.[1];
}

/**
 * One observer per sidebar. Git runs on the checkout's machine; gh runs locally,
 * using the person's existing authentication. No helper executable is required.
 * Maps include the machine in their keys so remote paths cannot collide.
 *
 * Each poll asks GitHub one GraphQL query covering every due checkout (see
 * pr-query.js for why), and pauses until the limit resets if GitHub says it's spent.
 */
export class PRStatusObserver {
  constructor() {
    this.places = new Map(); // Current checkout snapshots, replaced on refresh.
    this.checked = new Map(); // Checkout key -> last attempt time and branch.
    this.entries = new Map(); // Checkout key -> last published PRs or error.
    this.repositories = new Map(); // Checkout key -> its GitHub repositories (owner/name).
    this.issues = new Map(); // Checkout key -> issues linked to its branch ("owner/repo#N", git/issues.js).
    this.viewer = null; // My GitHub login, from each query.
    this.pausedUntil = 0; // Rate limited: no GitHub queries before this time.
  }

  refresh(places, cx) {
    this.places = new Map(
      places
        .filter((place) => place.folder)
        .map((place) => [prPlaceKey(place.machine, place.folder), place]),
    );
    for (const key of this.entries.keys()) if (!this.places.has(key)) this.entries.delete(key);
    for (const key of this.checked.keys()) if (!this.places.has(key)) this.checked.delete(key);
    for (const key of this.repositories.keys()) if (!this.places.has(key)) this.repositories.delete(key);
    for (const key of this.issues.keys()) if (!this.places.has(key)) this.issues.delete(key);
    if (this.busy || Date.now() < this.pausedUntil) return;

    const due = [...this.places].filter(([key, place]) => {
      const last = this.checked.get(key);
      return !last || last.branch !== place.branch || Date.now() - last.at >= PR_POLL_MS;
    });
    // checkNew runs frequently. Do not spawn tasks or redraw when nothing is due.
    if (!due.length) return;
    this.busy = true;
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
            if (target) asks.push({ key, place, target });
            else this.publish(key, place, { prs: [] });
          } catch (error) {
            this.publish(key, place, { error: error.message });
          }
        }
        if (asks.length) {
          let results;
          try {
            results = await this.ask(asks.map((a) => a.target));
          } catch (error) {
            results = asks.map(() => ({ error: error.message }));
          }
          asks.forEach((a, i) => this.publish(a.key, a.place, results[i]));
        }
        cx.notify();
      } finally {
        this.busy = false;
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

  publish(key, place, { prs, error }) {
    if (!this.isCurrent(key, place)) return;
    if (!error) return this.entries.set(key, { prs, branch: place.branch, updated: Date.now() });
    const previous = this.entries.get(key);
    // Retain last-good status on a network error, but never carry a
    // previous branch's PR across a branch switch.
    this.entries.set(key, {
      prs: previous?.branch === place.branch ? previous.prs : [],
      branch: place.branch,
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

  /** Every target's PRs (or error) from one GraphQL query. */
  async ask(targets) {
    const { query, paths } = buildPRQuery(targets);
    const result = await exec("gh", ["api", "graphql", "-f", `query=${query}`]);
    let response;
    try {
      response = JSON.parse(result.stdout);
    } catch {
      // gh prints no JSON when the request itself failed (auth, network, HTTP 403).
      const message = (result.stderr || "GitHub unavailable; check gh auth login").trim();
      if (/rate limit/i.test(message)) await this.pause();
      throw new Error(message);
    }
    if ((response.errors ?? []).some((e) => e.type === "RATE_LIMITED" || /rate limit/i.test(e.message)))
      await this.pause();
    if (response.data?.viewer?.login) this.viewer = response.data.viewer.login;
    return readPRResponse(response, targets, paths);
  }

  // Asking again before the reset only fails again. The REST rate_limit endpoint
  // is free; without it, wait five minutes.
  async pause() {
    const reset = await exec("gh", ["api", "rate_limit", "--jq", ".resources.graphql.reset"]).catch(() => null);
    const at = Number(reset?.stdout) * 1000;
    this.pausedUntil = at > Date.now() ? at : Date.now() + 5 * 60000;
  }
}
