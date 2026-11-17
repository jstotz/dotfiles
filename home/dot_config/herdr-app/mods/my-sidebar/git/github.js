// The one place the custom mods ask GitHub's GraphQL API, and the cache of its answers.
//
// Asks that are due go out together as one query (github-batch.js composes it):
//   prs       the checkouts pr-status.js queued (it reads their git first)
//   reviews   PRs that ask for my review, and ones I reviewed (reviews.js), every 2 min
//   assigned  issues assigned to me (issues.js), every 2 min
//   issues    full details for the issues my-issues asked for in gh.want.issues
//
// Module code is shared by every copy of this mod, so this coordinator is too: however
// many sidebars are open, one query goes out at a time. Each copy's Spaces view calls
// tick() from its timer; a send is a task of whichever copy ticked, and a send left
// unfinished by a closing copy is given up after BUSY_STALE_MS.
//
// Answers are kept in shared state, so they show at once after a restart and other mods
// can read them. The coordinator is the only writer of these keys, except gh.want:
//   gh.prs       { data: { "[machine, folder]": { branch, prs, error?, updated } }, at }  (pr-status.js)
//   gh.reviews   { list, error, at }                review requests (Tasks tab)
//   gh.assigned  { list, error, at }                assigned issues (Tasks tab)
//   gh.issues    { data: { "owner/repo#N": issue }, error, at, served }  (Issues panel)
//   gh.viewer    my GitHub login
//   gh.limit     { pausedUntil }: no query goes out before then
//   gh.want      { issues: { refs, at } }: written by my-issues to ask for those issues
// A key is written only when its value changed: every write redraws every mod.
import { exec, shared, setShared } from "herdr";
import { composeQuery, dueTopics, rateLimited, sending, keepIssues } from "./github-batch.js";
import { buildPRFields, readPRResponse } from "./pr-query.js";
import { REVIEW_FIELDS, readReviewResponse } from "./reviews.js";
import { ISSUE_FIELDS, readIssueResponse, SPACE_ISSUES_KEY } from "./issues.js";
import { buildIssueFields, readIssues } from "./issue-details.js";

export const GH = {
  prs: "gh.prs",
  reviews: "gh.reviews",
  assigned: "gh.assigned",
  issues: "gh.issues",
  viewer: "gh.viewer",
  limit: "gh.limit",
  want: "gh.want",
};

const QUERY_TIMEOUT_MS = 30000;

/** A search the Tasks tab lists: what GitHubSearch was, now asked by the coordinator. */
class Search {
  constructor(coordinator, key, fields, read, what) {
    this.coordinator = coordinator;
    this.key = key;
    this.fields = fields;
    this.read = read; // the answer -> the list; throws GitHub's error
    this.what = what; // for the log
    this.list = null; // null until the first answer
    this.error = null;
    this.at = 0; // when it was last asked
    this.force = false;
    this.busy = false;
  }

  /** Asks on the next tick if forced, else whenever it's due. Returns at once. */
  refresh(cx, force = false) {
    if (force) this.force = true;
    this.coordinator.tick(cx);
  }

  load() {
    const saved = shared(this.key);
    if (!saved) return;
    this.list = Array.isArray(saved.list) ? saved.list : null;
    this.error = saved.error ?? null;
    this.at = Number(saved.at) || 0;
  }

  value() {
    return { list: this.list, error: this.error, at: this.at };
  }

  // The part of the next query, and what to do with its answer.
  part() {
    this.busy = true;
    this.force = false;
    this.at = Date.now();
    return {
      fields: this.fields,
      apply: (response) => {
        this.list = this.read(response);
        this.error = null;
      },
      fail: (message) => {
        this.error = message;
        console.warn(`my-sidebar ${this.what}: ${message}`);
      },
      done: () => (this.busy = false),
    };
  }
}

class GitHub {
  constructor() {
    this.loaded = false;
    this.viewer = null;
    this.pausedUntil = 0;
    this.reviews = new Search(this, GH.reviews, REVIEW_FIELDS, readReviewResponse, "review requests");
    this.assigned = new Search(this, GH.assigned, ISSUE_FIELDS, readIssueResponse, "assigned issues");
    this.issues = { data: {}, error: null, at: 0, served: 0 };
    this.prQueue = []; // [{ targets, answer(results) }] from pr-status.js
    this.enabled = { reviews: false, assigned: false };
    this.busyAt = 0;
    this.written = {}; // key -> the JSON last written
  }

  // Picks up what the last run saved. Not at module load: shared state is read in a copy.
  load() {
    if (this.loaded) return;
    this.loaded = true;
    this.viewer = shared(GH.viewer) ?? null;
    this.pausedUntil = Number(shared(GH.limit)?.pausedUntil) || 0;
    this.reviews.load();
    this.assigned.load();
    const issues = shared(GH.issues);
    if (issues)
      this.issues = {
        data: issues.data ?? {},
        error: issues.error ?? null,
        at: Number(issues.at) || 0,
        served: Number(issues.served) || 0,
      };
    for (const key of Object.values(GH)) this.written[key] = JSON.stringify(shared(key) ?? null);
  }

  paused(now = Date.now()) {
    this.load();
    return now < this.pausedUntil;
  }

  /**
   * Queues PR lookups for the next send. `answer` gets one result per target, in
   * order: { prs } or { error }.
   */
  queuePRs(targets, answer) {
    if (targets.length) this.prQueue.push({ targets, answer });
  }

  /**
   * Sends one query if anything is due. `enabled` (from the sidebar's settings) says
   * whether to ask for review requests and assigned issues; without it, the last is kept.
   */
  tick(cx, enabled) {
    this.load();
    if (enabled) this.enabled = enabled;
    const now = Date.now();
    if (sending(this.busyAt, now)) return;
    const want = shared(GH.want)?.issues;
    const due = dueTopics({
      now,
      pausedUntil: this.pausedUntil,
      prsQueued: this.prQueue.length,
      reviews: { ...this.reviews, enabled: this.enabled.reviews },
      assigned: { ...this.assigned, enabled: this.enabled.assigned },
      issues: { refs: want?.refs, wantAt: Number(want?.at) || 0, served: this.issues.served },
    });
    if (!due.length) return;
    this.busyAt = now;
    const mine = this.busyAt;
    cx.spawn(async (cx) => {
      try {
        await this.send(due, want);
      } finally {
        if (this.busyAt === mine) this.busyAt = 0;
        this.save();
        cx.notify();
      }
    });
  }

  async send(due, want) {
    const parts = [];
    if (due.includes("prs")) parts.push(this.prPart());
    if (due.includes("reviews")) parts.push(this.reviews.part());
    if (due.includes("assigned")) parts.push(this.assigned.part());
    if (due.includes("issues")) parts.push(this.issuePart(want));
    let response;
    try {
      response = await this.graphql(composeQuery(parts));
    } catch (e) {
      const message = String(e.message ?? e);
      for (const p of parts) p.fail(message);
    }
    if (response)
      for (const p of parts) {
        try {
          p.apply(response);
        } catch (e) {
          p.fail(String(e.message ?? e));
        }
      }
    for (const p of parts) p.done?.();
  }

  prPart() {
    const asks = this.prQueue;
    this.prQueue = [];
    const targets = asks.flatMap((a) => a.targets);
    const { fields, fragments, paths } = buildPRFields(targets);
    const answer = (results) => {
      let at = 0;
      for (const a of asks) {
        a.answer(results.slice(at, at + a.targets.length));
        at += a.targets.length;
      }
    };
    return {
      fields,
      fragments,
      apply: (response) => answer(readPRResponse(response, targets, paths)),
      fail: (message) => answer(targets.map(() => ({ error: message }))),
    };
  }

  issuePart(want) {
    const refs = [...want.refs];
    const served = Number(want.at) || 0;
    const { fields, fragments } = buildIssueFields(refs);
    return {
      fields,
      fragments,
      apply: (response) => {
        const shown = Object.values(shared(SPACE_ISSUES_KEY) ?? {}).flat();
        this.issues = {
          data: keepIssues({ ...this.issues.data, ...readIssues(response, refs) }, [...shown, ...refs]),
          error: null,
          at: Date.now(),
          served,
        };
      },
      fail: (message) => {
        this.issues = { ...this.issues, error: message, at: Date.now(), served };
      },
    };
  }

  /**
   * One GraphQL query through gh, with my existing authentication. Throws when the
   * request itself failed; an answer with errors is returned for the caller to read,
   * since GitHub answers what it can. A spent rate limit pauses every ask until it resets.
   */
  async graphql(query) {
    this.load();
    if (this.paused()) throw new Error(`GitHub rate limit reached; asking again at ${new Date(this.pausedUntil).toLocaleTimeString()}`);
    const r = await exec("gh", ["api", "graphql", "-f", `query=${query}`], { timeout: QUERY_TIMEOUT_MS });
    let response;
    try {
      response = JSON.parse(r.stdout);
    } catch {
      // gh prints no JSON when the request itself failed (auth, network, HTTP 403).
      const message = (r.stderr || "GitHub unavailable; check gh auth login").trim();
      if (rateLimited(message)) await this.pause();
      throw new Error(message);
    }
    if (rateLimited(response)) await this.pause();
    if (response?.data?.viewer?.login) this.viewer = response.data.viewer.login;
    return response;
  }

  // Asking again before the reset only fails again. The REST rate_limit endpoint is
  // free; without it, wait five minutes.
  async pause() {
    const reset = await exec("gh", ["api", "rate_limit", "--jq", ".resources.graphql.reset"]).catch(() => null);
    const at = Number(reset?.stdout) * 1000;
    this.pausedUntil = at > Date.now() ? at : Date.now() + 5 * 60000;
    this.save();
  }

  /** Writes a key to shared state if its value changed. */
  write(key, value) {
    const text = JSON.stringify(value ?? null);
    if (this.written[key] === text) return;
    this.written[key] = text;
    setShared(key, value);
  }

  save() {
    this.write(GH.viewer, this.viewer);
    this.write(GH.limit, { pausedUntil: this.pausedUntil });
    this.write(GH.reviews, this.reviews.value());
    this.write(GH.assigned, this.assigned.value());
    this.write(GH.issues, this.issues);
  }
}

export const github = new GitHub();
