// The spaces list: right-aligned branches, nested worktrees and a PR status line.
// Repository facts follow each space's first terminal.
import { div } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle, Avatar, AvatarImage, AvatarFallback } from "gpui-base";
import {
  agents,
  spaces,
  machines,
  panes,
  run,
  openOverlay,
  hc,
  theme,
  shared,
  setShared,
  watchFolder,
  window,
  layout,
  appHome,
  home,
  checking,
  exec,
  readTextFile,
  writeTextFile,
} from "herdr";
import { prStatus, prPlaceKey, prAppearance, checksAppearance } from "../git/pr-status.js";
import { checksSummary } from "../git/checks.js";
import { stackRows } from "../git/stacks.js";
import { prTurns, turnLabel, turnText, yourTurn } from "../git/turn.js";
import { github } from "../git/github.js";
import { favicons } from "../git/favicons.js";
import { spaceFolder, checkoutKey, readCheckout } from "../git/checkouts.js";
import { loadSettings, duration } from "../settings.js";
import { findNode } from "./find-node.js";
import { TEXT, Icon, IconButton, Badge, Rail } from "./ui.js";
import { spaceGroups, DEFAULT_GROUP, within, reopenPinned, REOPEN_KEY } from "../git/groups.js";
import { isArchiving, runArchives } from "../git/archive.js";
import { READY_KEY, prsDone, warnings } from "../git/ready.js";
import { TASKS_KEY, prId, annotate } from "../git/reviews.js";
import { ISSUE_LINKS_KEY, SPACE_ISSUES_KEY, issueSpaces } from "../git/issues.js";
import { spaceJobs, runSpaceJobs } from "../git/work-spaces.js";
import { runStartRequests } from "../git/start.js";
import { confirmArchive } from "./space-menu.js";
import { textWidth, fitsBeside } from "./fit.js";

// The breadcrumb view asks here for a row to be scrolled into view:
// { at, key, machine, path }, `key` naming the row as rowAt does and `path` the
// spaces down to it, which unfold first (see revealAsked).
export const REVEAL_KEY = "my-sidebar.reveal";
// Each space's breadcrumb trail, by space ID (publishTrails).
export const TRAILS_KEY = "my-sidebar.trails";


const rowHeight = ({ rails }) => (rails.length ? 26 : 28);
// One stacked PR's line beneath its space (stackLines).
const STACK_LINE = 20;
const EMPTY_STACKS = new Map();
// A row's rails carried on beneath it: a branch becomes a line, an end becomes blank.
export const carry = (rails) => rails.map((k) => (k === "├" ? "│" : k === "└" ? "" : k));
const connector = (i, n) => (i === n - 1 ? "└" : "├");

// Watches and terminal events handle most changes. Poll visible repositories
// occasionally to catch edits and commits made outside Herdr.
const GIT_FALLBACK_MS = 15000;
// Preferences a person may change in the installed mod.json under `settings`.
// `combined` is read by the lists view: tabs, or spaces above agents.
// `review_requests` and `assigned_issues` (the Tasks tab) need `pull_request_status`:
// it tells which PRs and issues have spaces.
const DEFAULT_SETTINGS = {
  git: { retry_after: "15s" },
  pull_request_status: true,
  review_requests: true,
  assigned_issues: true,
  combined: true,
};

// What a stored color name looks like on an avatar (the same in every mod
// that draws space avatars): one strong color per hue, light and dark alike.
const AVATAR_COLORS = {
  ansi6: "#22a99a",
  ansi3: "#e3814f",
  ansi4: "#5b8def",
  ansi5: "#8b7cf6",
  ansi2: "#3fae6a",
  ansi1: "#d9649a",
};

// A space's tile: its icon when it has one, else its first letter on its color, which
// also stands in while the image loads. Also drawn by the breadcrumb view.
export function avatarTile(name, color, icon, t, size = 18) {
  const c = color ?? "ansi6";
  const fill = c.startsWith("#") ? c : (AVATAR_COLORS[c] ?? t[c]);
  const letter = (el) =>
    el
      .rounded((size * 5) / 18)
      .bg(fill)
      .items_center()
      .justify_center()
      .text_size(TEXT.avatar * (size / 18))
      .font_bold()
      .text_color("#ffffff")
      .child([...name][0]?.toUpperCase() ?? "?");
  if (!icon) return letter(h_flex().size(size).flex_none());
  return Avatar.new()
    .size(size)
    .flex_none()
    .rounded((size * 4) / 18)
    .overflow_hidden()
    .image(AvatarImage.new(icon).size_full())
    .fallback(letter(AvatarFallback.new().flex().size_full()));
}

// A space speaks up only when something in it needs you.
function glyph(status) {
  return status === "blocked" || status === "done" ? "●" : "·";
}

function tone(t, status) {
  return t[status] ?? t.unknown;
}

// Same tile style as the dotfiles favicon, relative to the app folder like favicons.
const HOME_AVATAR = "mods/my-sidebar/avatars/home.svg";

// The room a branch keeps beside a name on one line. A name never shrinks: one that
// wouldn't fit beside this much branch (and the PR) wraps over more lines, and the
// branch and PR go beneath it. The branch takes what's left, truncated.
// A folder with its home written as "~": this machine's home here, a usual home
// folder (/Users/me, /home/me, /root) on another machine.
function tildePath(folder, machine) {
  const mine = machine ? /^(\/Users\/[^/]+|\/home\/[^/]+|\/root)(?=\/|$)/.exec(folder)?.[1] : home().replace(/\/+$/, "");
  return mine && (folder === mine || folder.startsWith(`${mine}/`)) ? `~${folder.slice(mine.length)}` : folder;
}
// A wrapped name's lines: the text's line height, and the box its icons sit in so they
// line up with the first line.
const NAME_LINE = 18;
// localStorage key for the last run's Git reads (see loadGitCache).
const GIT_CACHE = "git.cache";
// The longest a new space stays hidden waiting for its first Git read, so it
// appears under its repo or parent instead of jumping there. Reads usually land
// well within it; it only runs out when Git can't be asked (a machine away).
const NEW_SPACE_WAIT_MS = 5000;
// "#1098" in a space's name, not inside a word or a URL ("a#1", "&#38;", "/#2").
const ISSUE_REF = /(?<![\w&/#])#([1-9][0-9]*)\b/g;

export class Spaces {
  // ── Lifecycle and refresh scheduling ──────────────────────────────────────

  init(_props, cx) {
    // Shared by every copy, as is the GitHub coordinator that asks for them all.
    this.prObserver = prStatus;
    this.reviews = github.reviews;
    this.issues = github.assigned;
    this.settings = DEFAULT_SETTINGS;
    this.applySettings(cx);
    // Repository caches are keyed by [machine, folder], so equal paths on
    // different machines cannot share Git or PR state. null means not a repo.
    this.git = Object.create(null);
    this.checked = {}; // Checkout key -> last Git read time.
    this.unsure = new Set(); // Transient failures, eligible for retry.
    this.pending = new Set(); // Deduplicated queue for the single Git reader.
    // The last run's reads, so rows start nested with their icons instead of
    // rearranging as each read lands. Each is reread before anything acts on it.
    this.stale = new Set();
    this.loadGitCache();

    this.busy = {}; // pane -> an agent working or a program in front of its shell
    this.ready = {}; // machine -> its layout was readable at the last look
    this.at = {}; // Space ID -> checkout key at the previous refresh.
    this.watching = new Map(); // local repos -> their pending folder watch
    // Spaces made while this runs wait (at most a moment) for their git, so a
    // worktree appears under its repo instead of jumping there.
    this.shown = new Set(spaces().map((s) => s.id));
    this.born = {};
    this.pressed = null;
    this.over = null;
    this.scroll = ScrollHandle.new(); // the list's position: the active space is brought into view through it
    this.activeAt = -1; // the active space's row among the list's children, -1 when not drawn
    this.rowAt = new Map(); // "space:<id>", "group-of:<member id>", "machine:<name>" -> list child
    this.revealAsk = shared(REVEAL_KEY)?.at ?? 0;
    this.reopenAsk = shared(REOPEN_KEY)?.at ?? 0;
    this.machines = [];
    this.folded = new Set();
    try {
      this.folded = new Set(JSON.parse(localStorage.getItem("machines.folded") ?? "[]"));
    } catch {
      /* Ignore invalid saved UI state. */
    }
    try {
      this.groupFolds = JSON.parse(localStorage.getItem("groups.folds") ?? "{}");
    } catch {
      this.groupFolds = {};
    }
    if (!this.groupFolds || typeof this.groupFolds !== "object" || Array.isArray(this.groupFolds)) this.groupFolds = {};
    spaceGroups.start(cx);
    this.refreshMachines(cx);
    cx.timer.every(15000, (cx) => this.refreshMachines(cx));
    // `git status` walks the whole tree, on another machine a process there:
    // only when its answer could have changed (see `due`).
    cx.timer.every(250, (cx) => this.checkNew(cx));
    // Archives asked for in the confirm dialog run here, where they outlive it.
    cx.timer.every(250, (cx) => runArchives(cx));
  }

  // Read the installed mod.json once; Herdr restarts the mod when it changes.
  applySettings(cx) {
    cx.spawn(async (cx) => {
      const { settings, problems } = await loadSettings("my-sidebar", DEFAULT_SETTINGS);
      this.settings = settings;
      for (const problem of problems) console.warn(`my-sidebar mod.json settings: ${problem}`);
      cx.notify();
    });
  }

  checkNew(cx) {
    const now = Date.now();
    const sp = spaces();
    // Closed pinned spaces keep their color for when they're back.
    this.updateColors([...sp, ...this.closedPins(sp)]);
    for (const s of sp) if (!this.shown.has(s.id)) this.born[s.id] ??= now;
    const ps = panes();
    this.publishParents(sp, ps);
    this.publishTrails(sp, ps);
    this.rememberPinned(sp, ps, cx);
    const reopen = shared(REOPEN_KEY);
    if (reopen?.at > this.reopenAsk) {
      this.reopenAsk = reopen.at;
      this.reopen({ id: reopen.id }, cx);
    }
    const places = sp.map((s) => {
      const tabs = new Set((s.tabs ?? []).map((tab) => tab.id));
      const folder = spaceFolder(s, ps);
      return {
        folder,
        machine: s.machine,
        branch:
          ps.find((p) => tabs.has(p.tab) && p.cwd === folder)?.branch ??
          this.git[prPlaceKey(s.machine, folder)]?.branch,
      };
    });
    const prs = this.settings.pull_request_status;
    if (prs) this.prObserver.refresh(places, cx);
    favicons.want(Object.values(this.git).map((g) => g?.repo), cx);
    // Sends whatever GitHub asks are due, from every mod, as one query.
    github.tick(cx, { reviews: prs && this.settings.review_requests, assigned: prs && this.settings.assigned_issues });
    this.updateStacks(sp, ps, cx);
    this.publishReady(sp, ps, cx);
    if (this.settings.pull_request_status) this.publishTasks(sp, ps, cx);
    // Closed pinned spaces keep their git read, so their worktrees stay nested beneath them.
    const due = this.due(now, [...sp, ...this.closedPins(sp)], ps);
    if (due.size) this.refreshGit(due, cx);
    if (sp.some((s) => !this.shown.has(s.id))) cx.notify();
  }

  // Pinned spaces that are closed, as stand-ins built from where they were.
  closedPins(sp = spaces()) {
    const open = new Set(sp.map((s) => s.id));
    return spaceGroups
      .pinnedIds()
      .filter((id) => !open.has(id) && spaceGroups.saved[id])
      .map((id) => {
        const { name, folder, machine } = spaceGroups.saved[id];
        return { id, name, folder, machine, tabs: [], closed: true };
      });
  }

  // Where each open pinned space is, written only when it changes, so a closed one
  // can be listed and reopened there.
  rememberPinned(sp, ps, cx) {
    if (checking() || this.remembering) return;
    const records = {};
    for (const s of sp) {
      if (!spaceGroups.isPinned(s.id)) continue;
      const record = { name: s.name, named: s.named !== false, folder: spaceFolder(s, ps) ?? null, machine: s.machine ?? null };
      if (JSON.stringify(spaceGroups.saved[s.id]) !== JSON.stringify(record)) records[s.id] = record;
    }
    if (!Object.keys(records).length) return;
    this.remembering = true;
    spaceGroups
      .remember(records, cx)
      .catch((e) => console.warn(`my-sidebar pins: ${e.message}`))
      .finally(() => (this.remembering = false));
  }

  // Places whose git could have changed: new ones (a new space, a cd), where a
  // command or an agent's turn just ended (a checkout, a commit, edits), those on
  // a machine that is back, and repos in view whose fallback is due.
  due(now, spaceList, paneList) {
    const places = Object.create(null);
    for (const space of spaceList) places[space.id] = checkoutKey(space, paneList);
    const used = new Set(Object.values(places).filter((key) => JSON.parse(key)[1]));
    this.forget(used);
    const due = new Set([...used].filter((key) => !(key in this.git) || this.stale.has(key)));

    this.addChangedBranches(due, now, spaceList, paneList, places);
    this.addRevisited(due, places, used);
    this.addFinishedWork(due, spaceList, paneList, places, used);
    this.addReconnected(due, used);
    this.addFallbacks(due, now, used);
    return due;
  }

  // Branch names arrive live from Herdr. Refresh richer Git metadata promptly
  // after a checkout, without waiting for the slower fallback poll.
  addChangedBranches(due, now, spaceList, paneList, places) {
    for (const space of spaceList) {
      const key = places[space.id];
      const folder = spaceFolder(space, paneList);
      const tabIDs = new Set((space.tabs ?? []).map((tab) => tab.id));
      const branch = paneList.find((pane) => tabIDs.has(pane.tab) && pane.cwd === folder)?.branch;
      const stale = branch && !this.unsure.has(key) && this.git[key]?.branch !== branch;
      if (stale && now - (this.checked[key] ?? 0) > 1000) due.add(key);
    }
  }

  // Returning to a previously visited folder still requires a fresh read.
  addRevisited(due, places, used) {
    for (const [id, key] of Object.entries(places)) {
      if (this.at[id] && this.at[id] !== key && used.has(key)) due.add(key);
    }
    this.at = places;
  }

  // A completed command may have changed sibling worktrees' ahead/behind too.
  addFinishedWork(due, spaceList, paneList, places, used) {
    const spaceByTab = {};
    for (const space of spaceList) {
      for (const tab of space.tabs ?? []) spaceByTab[tab.id] = space;
    }
    const busy = {};
    for (const pane of paneList) {
      if (!pane.terminal || !spaceByTab[pane.tab]) continue;
      busy[pane.pane] = pane.status === "working" || !(pane.program?.shell || pane.program?.agent);
      if (this.busy[pane.pane] && !busy[pane.pane]) {
        const key = places[spaceByTab[pane.tab].id];
        this.sameRepo(key, used).forEach((k) => due.add(k));
      }
    }
    this.busy = busy;
  }

  addReconnected(due, used) {
    for (const machine of machines()) {
      const ready = machine.layout === "ready";
      if (ready && this.ready[machine.name] === false) {
        for (const key of used) if (JSON.parse(key)[0] === machine.name) due.add(key);
      }
      this.ready[machine.name] = ready;
    }
  }

  addFallbacks(due, now, used) {
    if (!window().active) return;
    const every = duration(this.settings.git.retry_after, GIT_FALLBACK_MS);
    for (const key of used) {
      const watched = this.git[key] || this.unsure.has(key);
      const shown = !this.folded.has(JSON.parse(key)[0]);
      if (watched && shown && now - (this.checked[key] ?? 0) > every) due.add(key);
    }
  }

  // `key` and the other places in its repo (a commit there moves their ahead/behind).
  sameRepo(key, keys) {
    const repo = this.git[key]?.repo;
    return [key, ...(repo ? [...keys].filter((k) => this.git[k]?.repo === repo) : [])];
  }

  refreshMachines(cx) {
    cx.spawn(async (cx) => {
      try {
        const r = await hc(["machine", "ls", "--json"]);
        if (r.code === 0)
          this.machines = (JSON.parse(r.stdout).machines ?? []).filter((m) => !m.temporary);
      } catch {
        // Keep the last machine list if core is temporarily unavailable.
      }
      cx.notify();
    });
  }

  // One look at a time, each place once however often it was asked for meanwhile.
  refreshGit(keys, cx) {
    for (const k of keys) this.pending.add(k);
    if (this.refreshing) return;
    this.refreshing = true;
    cx.spawn(async (cx) => {
      // Places never read go first: a new space stays hidden until its read lands
      // (see `ordered`), so it mustn't wait behind a round of rereads.
      while (this.pending.size) {
        const keys = [...this.pending];
        const key = keys.find((k) => !(k in this.git)) ?? keys[0];
        this.pending.delete(key);
        await this.check(key, cx);
        // Drawn as soon as it's known, not after the rest of the queue.
        if (!this.stale.has(key)) cx.notify();
      }
      this.refreshing = false;
      this.saveGitCache();
      cx.notify();
    });
  }

  // ── Read-only Git metadata and local watches ──────────────────────────────

  // One place's git. A failure to ask (the machine is away) keeps what it showed.
  async check(key, cx) {
    const [on, cwd] = JSON.parse(key);
    this.checked[key] = Date.now();
    this.unsure.delete(key);
    try {
      const info = await readCheckout(cwd, on);
      this.git[key] = info;
      this.stale.delete(key);
      if (info && !on) this.watch(JSON.parse(info.repo)[1], cx);
    } catch {
      this.git[key] ??= null;
      this.unsure.add(key);
    }
  }

  loadGitCache() {
    try {
      const saved = JSON.parse(localStorage.getItem(GIT_CACHE) ?? "{}");
      for (const [key, info] of Object.entries(saved ?? {})) {
        if (info !== null && typeof info !== "object") continue;
        this.git[key] = info;
        this.stale.add(key);
      }
    } catch {
      /* Ignore an invalid cache: every place is read afresh. */
    }
  }

  // Only confirmed reads: a place still unread keeps what the last run saved.
  saveGitCache() {
    try {
      const saved = JSON.parse(localStorage.getItem(GIT_CACHE) ?? "{}") ?? {};
      for (const key of Object.keys(saved)) if (!(key in this.git)) delete saved[key];
      for (const [key, info] of Object.entries(this.git)) {
        if (!this.stale.has(key) && !this.unsure.has(key)) saved[key] = info;
      }
      localStorage.setItem(GIT_CACHE, JSON.stringify(saved));
    } catch {
      /* Caching is a convenience; the next run reads everything. */
    }
  }

  // Watches a local repo's git folder while some space shows it. `forget` cancels
  // the watch of a repo no space shows any more, so it frees its slot at once.
  watch(repo, cx) {
    if (this.watching.has(repo)) return;
    let current = watchFolder(repo);
    this.watching.set(repo, current);
    cx.spawn(async (cx) => {
      try {
        for (;;) {
          await current;
          if (this.watching.get(repo) !== current) return;
          const mine = JSON.stringify([null, repo]);
          const keys = Object.keys(this.git).filter((k) => this.git[k]?.repo === mine);
          if (!keys.length) break;
          this.refreshGit(keys, cx);
          current = watchFolder(repo);
          this.watching.set(repo, current);
        }
      } catch {
        /* The folder went away or the watch was cancelled. */
      }
      if (this.watching.get(repo) === current) this.watching.delete(repo);
    });
  }

  // Drops what's known about places no space is at, and the watches of repos only they used.
  forget(used) {
    for (const k of Object.keys(this.git)) {
      if (used.has(k)) continue;
      delete this.git[k];
      delete this.checked[k];
      this.unsure.delete(k);
      this.stale.delete(k);
    }
    const repos = new Set(Object.values(this.git).filter(Boolean).map((g) => g.repo));
    for (const [repo, pending] of this.watching) {
      if (repos.has(JSON.stringify([null, repo]))) continue;
      this.watching.delete(repo);
      pending.cancel?.();
    }
  }

  // ── Space navigation and worktree/machine grouping ────────────────────────

  // Tells the agents block, a separate copy, which main space each space belongs
  // to: the repository's open main checkout, else the repository's folder name.
  publishParents(sp, ps) {
    const known = sp.map((w) => ({ w, g: this.git[checkoutKey(w, ps)] })).filter((r) => r.g);
    const parents = {};
    for (const { w, g } of known) {
      const main = known.find((r) => r.g.repo === g.repo && !r.g.linked);
      const folder = JSON.parse(g.repo)[1]
        .replace(/\/\.git\/?$/, "")
        .split("/")
        .pop();
      parents[w.id] = { key: g.repo, label: main?.w.name || folder };
    }
    const text = JSON.stringify(parents);
    if (text === this.parentsText) return;
    this.parentsText = text;
    setShared("my-sidebar.space-parents", parents);
  }

  // Every space's place in the list, outermost first, for the breadcrumb view: its
  // machine when that isn't this computer, then each space it hangs beneath (a parent
  // it's nested under, else its main checkout's) with the named group between. All of
  // them, so a space just switched to has its trail at once.
  publishTrails(sp, ps) {
    const open = new Set(sp.map((s) => s.id));
    const colors = shared("space.colors") ?? {};
    const git = (w) => this.git[checkoutKey(w, ps)] ?? null;
    const above = (w) => {
      const parent = spaceGroups.parentOf(w.id);
      if (parent && open.has(parent) && !within(spaceGroups.parents, parent, w.id)) return sp.find((s) => s.id === parent);
      const g = git(w);
      if (!g?.linked) return null;
      return sp.find((s) => s.id !== w.id && !git(s)?.linked && git(s)?.repo === g.repo) ?? null;
    };
    const trails = {};
    for (const space of sp) {
      const trail = [];
      const seen = new Set();
      for (let w = space; w && !seen.has(w.id); w = above(w)) {
        seen.add(w.id);
        const linked = Boolean(git(w)?.linked);
        trail.unshift({
          kind: linked ? "worktree" : "space",
          label: w.name,
          id: w.id,
          // As its sidebar row draws it: a worktree the branch icon, a space its tile.
          ...(linked ? {} : { icon: this.avatarIcon(w), color: colors[w.id] ?? null }),
        });
        const group = spaceGroups.groupOf(w.id);
        if (group) trail.unshift({ kind: "group", label: group.name, id: group.name, member: w.id });
      }
      if (space.machine) trail.unshift({ kind: "machine", label: space.machine, id: space.machine });
      trails[space.id] = trail;
    }
    const text = JSON.stringify(trails);
    if (text === this.trailsText) return;
    this.trailsText = text;
    setShared(TRAILS_KEY, trails);
  }

  // This mod's own space menu: Herdr's items plus groups and pins.
  menu(w) {
    // A popup is as tall as its items; height is only the most.
    openOverlay({
      mod: "my-sidebar",
      kind: "popup",
      width: 220,
      height: 520,
      props: { view: "space-menu", space: w.id },
    });
  }

  groupMenu(group) {
    openOverlay({
      mod: "my-sidebar",
      kind: "popup",
      width: 200,
      height: 200,
      props: { view: "group-menu", group: group.name },
    });
  }

  toggleGroup(id, cx) {
    this.groupFolds[id] = !this.groupFolds[id];
    localStorage.setItem("groups.folds", JSON.stringify(this.groupFolds));
    cx.notify();
  }

  // Spaces in order, each worktree space moved under its main checkout's.
  ordered() {
    const sp = spaces();
    const ps = this.panes();
    const ready = (w) =>
      this.shown.has(w.id) ||
      checkoutKey(w, ps) in this.git ||
      Date.now() - (this.born[w.id] ??= Date.now()) > NEW_SPACE_WAIT_MS;
    for (const w of sp) if (!this.shown.has(w.id) && ready(w)) this.shown.add(w.id);
    const all = sp
      .map((w, i) => ({ w, i, g: this.git[checkoutKey(w, ps)] ?? null }))
      .filter((r) => this.shown.has(r.w.id));
    // A space nested under an open space hangs beneath it, wherever the parent is.
    // A loop someone wrote into the file by hand nests nothing.
    const open = new Set(all.map((r) => r.w.id));
    // Closed pinned spaces keep their place, drawn dim until clicked open again.
    // With their git, a closed main checkout still holds its repo's worktrees.
    this.closedPins(sp).forEach((w, n) => all.push({ w, i: sp.length + n, g: this.git[checkoutKey(w, ps)] ?? null }));
    const parentOf = (id) => {
      const parent = spaceGroups.parentOf(id);
      return parent && open.has(parent) && !within(spaceGroups.parents, parent, id) ? parent : null;
    };
    const children = new Map();
    for (const r of all) {
      const parent = parentOf(r.w.id);
      if (parent) children.set(parent, [...(children.get(parent) ?? []), r]);
    }
    const mains = new Set(all.filter((r) => r.g && !r.g.linked).map((r) => r.g.repo));
    const nested = (r) => r.g?.linked && mains.has(r.g.repo);
    const worktreesOf = new Map();
    const placed = new Set(); // repos whose worktrees are listed (under the first of its spaces)
    for (const r of all) {
      if (!r.g || r.g.linked || placed.has(r.g.repo)) continue;
      placed.add(r.g.repo);
      worktreesOf.set(r.w.id, all.filter((k) => nested(k) && k.g.repo === r.g.repo && !parentOf(k.w.id)));
    }
    this.children = children;
    this.worktreesOf = worktreesOf;
    const top = all
      .filter((r) => !parentOf(r.w.id) && !nested(r))
      .map((r) => ({ ...r, worktrees: worktreesOf.get(r.w.id) ?? [] }));
    // Repository -> group -> space: the top level, a space's child spaces and a main
    // checkout's worktrees each gather into groups once any of them is in a named group.
    // Beneath a space come its child spaces, then its worktrees, unless it is rolled up.
    const out = [];
    this.kidCounts = new Map();
    const emit = (r, rails, worktree) => {
      const kids = children.get(r.w.id) ?? [];
      const worktrees = r.worktrees ?? [];
      const count = kids.length + worktrees.length;
      this.kidCounts.set(r.w.id, count);
      out.push({ ...r, rails, worktree, kids: count });
      if (!count || this.rolledUp?.(r.w)) return;
      const base = carry(rails);
      if (kids.length)
        this.gather(
          kids.map((k) => ({ ...k, worktrees: worktreesOf.get(k.w.id) ?? [] })),
          base,
          true,
          `space:${r.w.id}`,
          out,
          emit,
          { more: worktrees.length > 0, worktree: (k) => Boolean(k.g?.linked) },
        );
      if (worktrees.length) this.gather(worktrees, base, true, `repo:${r.g.repo}`, out, emit);
    };
    this.gather(top, [], false, "top", out, emit);
    return out;
  }

  // How many spaces hang beneath a space (children and worktrees), as last drawn.
  kidCount(w) {
    return this.kidCounts?.get(w.id) ?? 0;
  }

  // Every space beneath one, at any depth.
  descendants(id, out = new Set()) {
    for (const r of [...(this.children?.get(id) ?? []), ...(this.worktreesOf?.get(id) ?? [])]) {
      if (out.has(r.w.id)) continue;
      out.add(r.w.id);
      this.descendants(r.w.id, out);
    }
    return out;
  }

  // Lays out `members` under `base` rails. Without named groups they list as they are;
  // with them, "New" (the ungrouped) comes first, then named groups in their
  // order, each listing its pinned spaces first. `line` draws connectors to them;
  // `more` says siblings follow, so the last connector continues the rail. `worktree`
  // marks rows drawn as worktrees: a flag for all of them, or a test per row.
  gather(members, base, line, key, out, emit, { more = false, worktree = line } = {}) {
    const isWorktree = (r) => (typeof worktree === "function" ? worktree(r) : worktree);
    const end = (i, n) => (more ? "├" : connector(i, n));
    const named = new Map();
    const loose = [];
    for (const r of members) {
      const group = spaceGroups.groupOf(r.w.id);
      if (group) named.set(group.name, [...(named.get(group.name) ?? []), r]);
      else loose.push(r);
    }
    if (!named.size) {
      const pinned = spaceGroups.pinned;
      const place = (r) => (pinned.includes(r.w.id) ? pinned.indexOf(r.w.id) : Infinity);
      const sorted = [...members].sort((a, b) => place(a) - place(b) || a.i - b.i);
      sorted.forEach((r, i) => emit(r, line ? [...base, end(i, sorted.length)] : base, isWorktree(r)));
      return;
    }
    const groups = [
      ...(loose.length ? [{ name: DEFAULT_GROUP, rows: loose, pinned: spaceGroups.pinned }] : []),
      ...spaceGroups.groups
        .filter((g) => named.has(g.name))
        .map((g) => ({ name: g.name, rows: named.get(g.name), pinned: g.pinned })),
    ];
    groups.forEach((group, n) => {
      const rails = line ? [...base, end(n, groups.length)] : base;
      const id = `${key}:${group.name}`;
      const folded = Boolean(this.groupFolds[id]);
      const place = (r) => {
        const at = group.pinned.indexOf(r.w.id);
        return at < 0 ? Infinity : at;
      };
      const rows = [...group.rows].sort((a, b) => place(a) - place(b) || a.i - b.i);
      out.push({ group: { id, name: group.name, rows, folded }, rails, machine: rows[0].w.machine ?? null });
      if (!folded) rows.forEach((r, i) => emit(r, [...carry(rails), connector(i, rows.length)], isWorktree(r)));
    });
  }

  // A group's heading: fold chevron, name, count, and folded, its spaces' state.
  groupRow(r, t) {
    const { group, rails } = r;
    const ids = new Set(group.rows.map((x) => x.w.id));
    const RANK = { blocked: 4, done: 3, working: 2, idle: 1 };
    const top = group.folded
      ? agents()
          .filter((a) => ids.has(a.space))
          .reduce((most, a) => ((RANK[a.status] ?? 0) > (RANK[most] ?? 0) ? a.status : most), null)
      : null;
    const head = h_flex()
      .id(`group-${group.id}`)
      .h(24)
      .px(8)
      .gap(6)
      .flex_none()
      .items_center()
      .rounded(7)
      .text_size(TEXT.body)
      .text_color(t.muted)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => this.toggleGroup(group.id, cx))
      .when(group.name !== DEFAULT_GROUP, (el) => el.on_mouse_down("right", () => this.groupMenu(group)))
      .child(Icon(group.folded ? "chevron-right" : "chevron-down", 11).text_color(t.dim))
      // The theme's accent, softened: apart from the gray rows beneath spaces and the white names.
      .child(div().min_w(0).truncate().font_medium().text_color(t.accent + "cc").child(group.name))
      .child(Badge(group.rows.length))
      .child(div().flex_1())
      .when(Boolean(top), (el) => el.child(this.statusIcon?.(top) ?? div().text_color(tone(t, top)).child(glyph(top))));
    if (!rails.length) return head;
    if (!this.under) return head.pl(8 + 22 * rails.length);
    return h_flex().w_full().min_w(0).children(rails.map((k) => Rail(k, 12))).child(head.flex_1().min_w(0));
  }

  // The rows, under a header per machine once one isn't this computer.
  grouped(t, collapsed) {
    // Rows ask for panes many times each, and every panes() call copies the whole
    // list: share one snapshot for this render, or a long list runs out of time.
    this.paneSnapshot = panes();
    try {
      return this.groupedRows(t, collapsed);
    } finally {
      this.paneSnapshot = null;
    }
  }

  // The pane list for this render, or a fresh one outside of rendering.
  panes() {
    return this.paneSnapshot ?? panes();
  }

  groupedRows(t, collapsed) {
    const rows = this.ordered();
    // `under`, set by the lists view, adds rows beneath a space: its agents.
    const draw = (r) =>
      r.group
        ? collapsed ? [] : [this.groupRow(r, t)]
        : r.w.closed
          ? [collapsed ? this.closedCompact(r, t) : this.closedRow(r, t)]
          : collapsed ? [this.compact(r, t)] : [this.row(r, t), ...(this.under?.(r) ?? [])];
    const remote = [
      ...new Set([
        ...rows.map((r) => (r.group ? r.machine : r.w.machine)).filter(Boolean),
        ...this.machines.map((m) => m.name),
      ]),
    ].sort();
    // Where the active space's row lands among what this returns: the list scrolls by its
    // direct children, so headers, group rows and the agents under a space count too.
    this.activeAt = -1;
    this.rowAt = new Map();
    const out = [];
    const add = (r) => {
      if (!r.group && r.w.active) this.activeAt = out.length;
      if (r.group) for (const k of r.group.rows) this.rowAt.set(`group-of:${k.w.id}`, out.length);
      else this.rowAt.set(`space:${r.w.id}`, out.length);
      out.push(...draw(r));
    };
    if (!remote.length) {
      if (this.machineLoading(null) && !rows.length) return [this.loadingRow(null, t, collapsed)];
      rows.forEach(add);
      return out;
    }
    for (const m of [null, ...remote]) {
      this.rowAt.set(`machine:${m ?? ""}`, out.length);
      out.push(this.machineHeader(m, t, collapsed));
      if (this.folded.has(m)) continue;
      const mine = rows.filter((r) => ((r.group ? r.machine : r.w.machine) ?? null) === m);
      if (mine.length) mine.forEach(add);
      else out.push(this.machineLoading(m) ? this.loadingRow(m, t, collapsed) : this.newSpaceRow(m, t, collapsed));
    }
    return out;
  }

  machineLoading(m) {
    const layout = machines().find((k) => k.name === m)?.layout;
    return (
      layout === "loading" ||
      (!layout && this.machines.some((k) => k.name === m && k.state === "connected")) ||
      spaces().some((s) => (s.machine ?? null) === m && !this.shown.has(s.id))
    );
  }

  loadingRow(m, t, collapsed) {
    return div()
      .id(`machine-loading-${m ?? "local"}`)
      .h(28)
      .flex_none()
      .px(8)
      .text_size(TEXT.small)
      .text_color(t.dim)
      .child(collapsed ? "…" : "Loading…");
  }

  newSpaceRow(m, t, collapsed) {
    return h_flex()
      .id(`machine-new-${m ?? "local"}`)
      .h(28)
      .flex_none()
      .px(8)
      .gap(7)
      .items_center()
      .rounded(7)
      .text_size(TEXT.small)
      .text_color(t.dim)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click(() => run("space.new", m ? { machine: m } : {}))
      .child(Icon("plus", 12))
      .when(!collapsed, (el) => el.child("New space there"));
  }

  machineHeader(m, t, collapsed) {
    const machine = this.machines.find((k) => k.name === m);
    const connected = !m || machine?.state === "connected";
    const head = h_flex()
      .id(`machine-${m ?? "local"}`)
      .h(26)
      .flex_none()
      .px(collapsed ? 2 : 8)
      .gap(7)
      .items_center()
      .text_size(TEXT.caption)
      .text_color(t.dim)
      .cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => {
        if (!this.folded.delete(m)) this.folded.add(m);
        localStorage.setItem("machines.folded", JSON.stringify([...this.folded]));
        cx.notify();
      })
      .child(Icon(m ? "server" : "monitor", 13));
    if (collapsed) return head;
    return head
      .child(
        div()
          .flex_1()
          .truncate()
          .child(m ?? "This computer"),
      )
      .when(!connected, (el) =>
        el.child(
          div()
            .flex_none()
            .child((machine?.state ?? "asleep").replace(/_/g, " ")),
        ),
      )
      .when(connected, (el) => el.child(this.machineAddButton(m, t)))
      .child(
        div()
          .size(6)
          .rounded(3)
          .flex_none()
          .bg(connected ? t.ansi2 : t.dim),
      )
      .child(Icon(`chevron-${this.folded.has(m) ? "right" : "down"}`, 11));
  }

  machineAddButton(m, t) {
    return div()
      .id(`machine-add-${m ?? "local"}`)
      .flex_none()
      .px(4)
      .rounded(4)
      .hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        run("space.new", m ? { machine: m } : {});
      })
      .child("+");
  }

  // ── Branch and PR descriptions ───────────────────────────────────────────

  // The branch lives in the name's tooltip (spaceTip).

  // ── Ready to archive ──────────────────────────────────────────────────────

  // A worktree space whose PRs are done (merged, or someone else's that I approved),
  // with no agent working or blocked in it: what to show, or null.
  readiness(w, ps, busy) {
    if (busy.has(w.id) || isArchiving(w.id)) return null;
    const key = checkoutKey(w, ps);
    const g = this.git[key];
    // A cached read could hide new uncommitted changes: wait for a fresh one.
    if (!g?.linked || this.stale.has(key)) return null;
    // A space looking after a stack is done when every PR it shows is.
    const stacked = this.stacks().get(w.id);
    if (stacked?.some((row) => !row.pr)) return null;
    const prs = stacked ? stacked.map((row) => row.pr) : (this.checkoutStatus(w, ps)?.prs ?? []);
    const reason = prsDone(prs, this.prObserver.viewer);
    if (!reason) return null;
    return {
      space: w.id,
      name: w.name,
      folder: JSON.parse(key)[1],
      machine: w.machine ?? null,
      reason,
      warnings: warnings(g),
      prs: prs.map((pr) => ({ repository: pr.repository, number: pr.number, title: pr.title, url: pr.url, state: pr.state })),
    };
  }

  // Runs on the sidebar's timer; publishes only when the list changes.
  publishReady(sp, ps, cx) {
    const busy = new Set(
      agents()
        .filter((a) => a.status === "working" || a.status === "blocked")
        .map((a) => a.space),
    );
    this.ready = new Map();
    for (const w of sp) {
      const r = this.readiness(w, ps, busy);
      if (r) this.ready.set(w.id, r);
    }
    const list = [...this.ready.values()];
    const text = JSON.stringify(list);
    if (text === this.readyText) return;
    this.readyText = text;
    setShared(READY_KEY, list);
    if (!checking()) this.writeReady(list, cx);
  }

  writeReady(list, cx) {
    const folder = `${appHome()}/data/my-sidebar`;
    const file = `${folder}/ready.json`;
    const text = `${JSON.stringify({ updated: new Date().toISOString(), spaces: list }, null, 2)}\n`;
    // One write at a time, in order: each replaces what the last one wrote.
    this.readyWrites = (this.readyWrites ?? exec("mkdir", ["-p", folder]))
      .then(async () => writeTextFile(file, text, await readTextFile(file)))
      .catch((e) => console.warn(`my-sidebar ready.json: ${e.message ?? e}`));
  }

  // ── Tasks ─────────────────────────────────────────────────────────────────

  // My tasks for the Tasks tab: the PRs I review and the issues assigned to me, each
  // with the space holding it (or where Start would make its worktree). Also each
  // space's issues for the Issues panel, and runs the spaces the tab asked for.
  publishTasks(sp, ps, cx) {
    const { review_requests: reviews, assigned_issues: issues } = this.settings;
    // A link changed (Link issues…, my-sidebar-issues, Start): read every checkout again.
    const links = shared(ISSUE_LINKS_KEY) ?? 0;
    if (links !== this.linksSeen) {
      if (this.linksSeen !== undefined) this.prObserver.recheck();
      this.linksSeen = links;
    }
    const spaceOf = new Map();
    const checkouts = [];
    const issueLinks = [];
    const spaceCheckouts = [];
    for (const w of sp) {
      const key = checkoutKey(w, ps);
      const [machine, folder] = JSON.parse(key);
      const linked = Boolean(this.git[key]?.linked);
      checkouts.push({ folder, machine, repositories: this.prObserver.repositories.get(key) ?? [], linked });
      const prs = this.prObserver.entries.get(key)?.prs ?? [];
      // A worktree beats the main checkout when both are on the PR's branch.
      for (const pr of prs) {
        const id = prId(pr.repository, pr.number);
        if (!spaceOf.has(id) || linked) spaceOf.set(id, w.id);
      }
      // Its issues: linked to its branch, then closed by its PR.
      const refs = [...(this.prObserver.issues.get(key) ?? []), ...prs.flatMap((pr) => pr.closes ?? [])];
      if (refs.length) issueLinks.push({ space: w.id, linked, issues: refs });
      spaceCheckouts.push({
        space: w.id,
        name: w.name,
        folder,
        machine: machine ?? null,
        branch: this.git[key]?.branch ?? null,
        linked: this.prObserver.issues.get(key) ?? [],
        closed: prs.flatMap((pr) => (pr.closes ?? []).map((ref) => ({ ref, pr: pr.number }))),
      });
    }
    if (!checking()) this.writeSpaces(spaceCheckouts);
    const byIssue = issueSpaces(issueLinks);
    for (const [id, space] of byIssue.spaceOf) if (!spaceOf.has(id)) spaceOf.set(id, space);
    const spaceIssues = JSON.stringify(byIssue.bySpace);
    if (spaceIssues !== this.spaceIssuesText) {
      this.spaceIssuesText = spaceIssues;
      setShared(SPACE_ISSUES_KEY, byIssue.bySpace);
    }
    runSpaceJobs(new Set(spaceOf.keys()), cx);
    // Until every space's PRs are known, a task with a space could look like it has none.
    const places = [...this.prObserver.places.keys()];
    if (!places.every((key) => this.prObserver.entries.has(key))) return;
    const listed = [...(this.reviews.list ?? []), ...(this.issues.list ?? [])];
    runStartRequests({ spaceOf, checkouts, listed }, cx);
    const polls = [reviews && this.reviews, issues && this.issues].filter(Boolean);
    if (!polls.length || polls.some((p) => !p.list && !p.error)) return;
    const list = annotate(
      polls.flatMap((p) => p.list ?? []),
      spaceOf,
      spaceJobs(),
      checkouts,
    );
    const errors = polls.map((p) => p.error).filter(Boolean);
    const value = { list, error: errors.join("\n") || null, updated: Math.max(...polls.map((p) => p.at)) };
    const text = JSON.stringify(value);
    if (text === this.tasksText) return;
    this.tasksText = text;
    setShared(TASKS_KEY, value);
    if (!checking()) this.writeTasks(value);
  }

  // Each space's checkout and issues for my-sidebar-issues (agents, scripts):
  // <app home>/data/my-sidebar/spaces.json. The checkout is its first terminal's
  // folder (checkouts.js), which a space's own `folder` in `herdr-app ls` may not be.
  writeSpaces(list) {
    const text = JSON.stringify(list);
    if (text === this.spacesText) return;
    this.spacesText = text;
    const folder = `${appHome()}/data/my-sidebar`;
    const file = `${folder}/spaces.json`;
    const body = `${JSON.stringify({ updated: new Date().toISOString(), spaces: list }, null, 2)}\n`;
    this.spaceWrites = (this.spaceWrites ?? exec("mkdir", ["-p", folder]))
      .then(async () => writeTextFile(file, body, await readTextFile(file)))
      .catch((e) => console.warn(`my-sidebar spaces.json: ${e.message ?? e}`));
  }

  // The list for my-sidebar-tasks (agents, scripts): <app home>/data/my-sidebar/tasks.json.
  writeTasks({ list, error }) {
    const folder = `${appHome()}/data/my-sidebar`;
    const file = `${folder}/tasks.json`;
    const name = (id) => spaces().find((s) => s.id === id)?.name ?? null;
    const tasks = list.map(({ checkout, job, ...t }) => ({
      ...t,
      spaceName: t.space ? name(t.space) : null,
      starting: Boolean(job),
      startable: Boolean(checkout), // an open space has its repository checked out
    }));
    const text = `${JSON.stringify({ updated: new Date().toISOString(), error, tasks }, null, 2)}\n`;
    this.taskWrites = (this.taskWrites ?? exec("mkdir", ["-p", folder]))
      .then(async () => writeTextFile(file, text, await readTextFile(file)))
      .catch((e) => console.warn(`my-sidebar tasks.json: ${e.message ?? e}`));
  }

  // Ready to archive, in place of the PR badge: the archive icon (click: the
  // archive confirmation), a mark when archiving would lose work, and the PR number.
  readyBadge(w, ready, t, compact = false) {
    const pr = this.checkoutPRs(w)[0];
    const tip = [`Ready to archive: ${ready.reason}`, ...ready.warnings.map((x) => `Would lose ${x}`), "Click to archive"];
    const icon = h_flex()
      .id(`space-ready-${w.id}`)
      .gap(2)
      .flex_none()
      .items_center()
      .rounded(4)
      .cursor_pointer()
      .text_color(t.done)
      .hover((s) => s.bg(t.hover))
      .tooltip(tip.join("\n"))
      .accessibility_label(`Archive ${w.name}`)
      // The row selects on mouse-up: keep both from reaching it.
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_mouse_up("left", (_e, cx) => {
        cx.stop_propagation();
        confirmArchive(w.id);
      })
      .child(Icon("archive", 13).flex_none())
      .when(ready.warnings.length > 0, (el) => el.child(div().text_size(TEXT.caption).font_bold().text_color(t.blocked).child("!")));
    return h_flex()
      .gap(4)
      .flex_none()
      .items_center()
      .child(icon)
      .when(!compact && Boolean(pr), (el) => el.child(this.prNumber(w, pr, prAppearance(pr, t))));
  }

  // At the right: the checkout's pull request, and ahead/behind on the selected space.
  // `trailing`, set by the lists view, adds a folded space's status.
  gitTail(g, active, t, w, withTrailing = true) {
    if (w && isArchiving(w.id))
      return h_flex()
        .flex_none()
        .gap(5)
        .items_center()
        .text_size(TEXT.label)
        .text_color(t.dim)
        .child("archiving")
        .child(Icon("spinner", 12).text_color(t.muted).spin(900));
    const ready = w && this.ready?.get(w.id);
    const pr = ready ? this.readyBadge(w, ready, t) : w ? this.prBadge(w, t) : null;
    const trailing = w && withTrailing ? (this.trailing?.(w) ?? []) : [];
    return h_flex()
      .flex_none()
      .gap(5)
      .items_center()
      .text_size(TEXT.label)
      .text_color(t.dim)
      .when(Boolean(pr), (el) => el.child(pr))
      .when(active && g?.ahead > 0, (el) => el.child(Badge(`\u2191${g.ahead}`)))
      .when(active && g?.behind > 0, (el) => el.child(Badge(`\u2193${g.behind}`)))
      .children(trailing);
  }

  // The branch and PR must describe the same checkout: the space's first
  // terminal, matching Herdr's space naming and worktree grouping semantics.
  checkoutStatus(w, ps = this.panes()) {
    const folder = spaceFolder(w, ps);
    const tabs = new Set((w.tabs ?? []).map((tab) => tab.id));
    const branch =
      ps.find((pane) => tabs.has(pane.tab) && pane.cwd === folder)?.branch ??
      this.git[prPlaceKey(w.machine, folder)]?.branch;
    const status = this.prObserver.entries.get(prPlaceKey(w.machine, folder));
    return status?.branch === branch ? status : null;
  }

  checkoutPRs(w) {
    return this.checkoutStatus(w)?.prs ?? [];
  }

  // Space id -> its stack rows (git/stacks.js), for spaces showing more than their own
  // PR. Worked out on the timer (updateStacks): rendering only reads it.
  stacks() {
    return this.stackMap ?? EMPTY_STACKS;
  }

  // The PR lines beneath a space: its stack's, else its own PRs, drawn the same way.
  prLines(w) {
    const stacked = this.stacks().get(w.id);
    if (stacked) return stacked;
    return this.checkoutPRs(w).map((pr) => ({
      branch: pr.headRefName ?? "",
      number: pr.number,
      pr,
      current: true,
      merged: pr.state === "MERGED",
    }));
  }

  updateStacks(sp, ps, cx) {
    const input = sp.map((w) => {
      const status = this.checkoutStatus(w, ps);
      return { space: w.id, machine: w.machine ?? null, branch: status?.branch ?? null, stack: status?.stack ?? null };
    });
    const key = JSON.stringify(input);
    if (key === this.stackKey) return;
    this.stackKey = key;
    this.stackMap = stackRows(input);
    cx.notify();
  }

  // Under a space looking after a stack: one line per PR, bottom of the stack first,
  // a small triangle on the one checked out. Merged layers stay, their titles faded,
  // so the lines show how far through the stack it is. Each PR's icon lines up with
  // the space's name: the triangle and its gap sit in front of it. Every number gets the
  // widest one's room and a marker's, so the titles after them line up.
  stackLines(r, list, t) {
    const { w } = r;
    // Digits differ in width in the UI font: size for the widest guess at each.
    const digits = Math.max(0, ...list.map((row) => String(row.number ?? "").length));
    const numberWidth = Math.ceil(textWidth(`#${"0".repeat(digits)}`, TEXT.caption));
    return list.map((row) =>
      h_flex()
        .id(`space-stack-${w.id}-${row.pr?.repository ?? ""}-${row.number ?? row.branch}`)
        .h(STACK_LINE)
        .pl(Math.max(0, this.nameIndent(r) - 10 - 5))
        .pr(2)
        .gap(5)
        .items_center()
        .text_size(TEXT.caption)
        .child(
          div()
            .w(10)
            .flex_none()
            .text_size(15)
            .text_color(t.dim)
            .when(row.current && list.length > 1, (el) => el.tooltip("Checked out").child("\u25b8")),
        )
        .child(row.pr ? this.stackPR(w, row, t, numberWidth) : this.stackPending(row, t, numberWidth)),
    );
  }

  stackPR(w, row, t, numberWidth) {
    const { pr } = row;
    const status = prAppearance(pr, t);
    const turns = prTurns(pr, this.prObserver.viewer);
    const who = turnLabel(turns, this.prObserver.viewer);
    const mine = yourTurn(turns);
    const faded = row.merged && !row.current;
    return h_flex()
      .flex_1()
      .min_w(0)
      .gap(4)
      .items_center()
      .tooltip(`${this.prTip(pr, status)}\n${row.branch}${row.current ? " (checked out)" : ""}`)
      .child(Icon(status.icon).size(12).flex_none().text_color(status.color).when(faded, (el) => el.opacity(0.55)))
      .child(
        div()
          .flex_none()
          .text_color(status.color)
          .when(faded, (el) => el.opacity(0.55))
          .child(this.prNumber(w, pr, status, numberWidth)),
      )
      .child(
        div()
          .flex_1()
          .min_w(0)
          .truncate()
          .text_color(t.dim)
          .when(row.merged && !row.current, (el) => el.opacity(0.55))
          .child(pr.title ?? row.branch),
      )
      .when(Boolean(who), (el) =>
        el.child(
          div()
            .flex_none()
            .text_color(mine ? t.blocked : t.dim)
            .when(mine, (d) => d.font_bold())
            .child(who),
        ),
      );
  }

  // A layer whose PR GitHub hasn't answered for yet, or that has none. One gh stack
  // has marked merged shows the merged icon and number meanwhile, title faded.
  stackPending(row, t, numberWidth) {
    const label = (text) => div().flex_1().min_w(0).truncate().text_color(t.dim).child(text);
    if (!row.merged) return label(row.number ? `#${row.number} ${row.branch}` : row.branch);
    const status = prAppearance({ state: "MERGED" }, t);
    return h_flex()
      .flex_1()
      .min_w(0)
      .gap(4)
      .items_center()
      .child(Icon(status.icon).size(12).flex_none().text_color(status.color).when(!row.current, (el) => el.opacity(0.55)))
      .child(
        h_flex()
          .flex_none()
          .gap(3)
          .items_center()
          .text_color(status.color)
          .when(!row.current, (el) => el.opacity(0.55))
          .child(div().w(numberWidth).flex_none().child(`#${row.number}`))
          .child(this.checksMarker(this.prMarker({ state: "MERGED" }))),
      )
      .child(label(row.branch).when(!row.current, (el) => el.opacity(0.55)));
  }

  // Keep ordinary clicks available to the enclosing space row. Modified link
  // presses must stop both mouse events: the row selects on mouse-up, not click.
  isPRLinkClick(event) {
    return window().platform === "macos"
      ? Boolean(event.modifiers?.platform)
      : Boolean(event.modifiers?.control || event.modifiers?.platform);
  }

  // The PR's state, and whose move it waits on, for its tooltips.
  prTip(pr, status) {
    const turn = turnText(prTurns(pr, this.prObserver.viewer), this.prObserver.viewer);
    const checks = checksSummary(pr)?.text;
    return `${pr.repository}#${pr.number} · ${status.label}${checks ? `\n${checks}` : ""}${turn ? `\n${turn}` : ""}\n${pr.title}`;
  }

  // `numberWidth`, in a stack's lines, gives every number the same room and keeps the
  // marker's slot when there is none, so the titles after them line up.
  prNumber(w, pr, status, numberWidth = null) {
    const checks = this.prMarker(pr);
    const url = pr.url || `https://github.com/${pr.repository}/pull/${pr.number}`;
    const shortcut = window().platform === "macos" ? "Cmd" : "Ctrl";
    return div()
      .id(`space-pr-link-${w.id}-${pr.repository}-${pr.number}`)
      .text_size(TEXT.caption)
      .cursor_pointer()
      .tooltip(`${this.prTip(pr, status)}\n${url}\n${shortcut}-click to open`)
      .on_mouse_down("left", (event, cx) => {
        if (!this.isPRLinkClick(event)) return;
        cx.stop_propagation();
        this.pressed = null;
        this.over = null;
      })
      .on_mouse_up("left", (event, cx) => {
        if (this.isPRLinkClick(event)) cx.stop_propagation();
      })
      .on_click((event, cx) => {
        if (!this.isPRLinkClick(event)) return;
        cx.stop_propagation();
        cx.open_url(url);
      })
      .child(
        h_flex()
          .gap(3)
          .items_center()
          .child(numberWidth ? div().w(numberWidth).flex_none().child(`#${pr.number}`) : `#${pr.number}`)
          .when(Boolean(checks), (el) => el.child(this.checksMarker(checks)))
          .when(!checks && Boolean(numberWidth), (el) => el.child(div().size(10).flex_none())),
      );
  }

  // What goes beside a PR's number: its checks while open, a purple check once merged
  // (so a stack's merged lines keep their titles in line with the open ones').
  prMarker(pr) {
    const t = theme();
    if (pr.state === "MERGED") return { icon: "check", color: t.ansi5 };
    return checksAppearance(checksSummary(pr), t);
  }

  // Beside a PR's number, its checks: running, failed, queued or passed.
  // Every marker takes the same 10px slot. Running checks show a still dot, as GitHub
  // does: a spinner on every busy PR drew the eye too much.
  checksMarker(checks) {
    return Icon(checks.icon, 10).text_color(checks.color);
  }

  prBadge(w, t, compact = false) {
    const prs = this.checkoutPRs(w);
    if (!prs.length) return null;
    // The PR lines beneath the space (prLines) show its PRs in full; only compact rows badge them.
    if (!compact && this.prLines(w).length) return null;
    const badge = h_flex().gap(5).flex_none().items_center();
    // Keep the sidebar width bounded when a branch targets several base repos.
    for (const pr of prs.slice(0, 1)) {
      const status = prAppearance(pr, t);
      // Whose move it is: "you" stands out, someone else's is dim. Compact rows get a dot when it's mine.
      const turns = prTurns(pr, this.prObserver.viewer);
      const who = turnLabel(turns, this.prObserver.viewer);
      const mine = yourTurn(turns);
      badge.child(
        h_flex()
          .id(`space-pr-${w.id}-${pr.repository}-${pr.number}`)
          .gap(3)
          .items_center()
          .text_color(status.color)
          .tooltip(this.prTip(pr, status))
          .child(Icon(`${status.icon}`).size(13).flex_none())
          .when(!compact, (el) => el.child(this.prNumber(w, pr, status)))
          .when(!compact && Boolean(who), (el) =>
            el.child(
              div()
                .text_size(TEXT.caption)
                .text_color(mine ? t.blocked : t.dim)
                .when(mine, (d) => d.font_bold())
                .child(who),
            ),
          )
          .when(compact && mine, (el) => el.child(div().size(5).rounded(3).bg(t.blocked))),
      );
    }
    if (!compact && prs.length > 1)
      badge.child(
        div()
          .text_size(TEXT.caption)
          .text_color(t.dim)
          .tooltip(
            prs
              .slice(1)
              .map((pr) => `${pr.repository}#${pr.number} · ${pr.title}`)
              .join("\n"),
          )
          .child(`+${prs.length - 1}`),
      );
    return badge;
  }

  // Under the row only when the PR lookup failed; the PR itself sits at the row's right.
  prLine(w, t, tree) {
    const status = this.checkoutStatus(w);
    return h_flex()
      .id(`space-pr-line-${w.id}`)
      .h(20)
      .pl(tree ? 44 : 27)
      .items_center()
      .tooltip(`PR refresh failed: ${status.error}`)
      .child(
        div()
          .text_size(TEXT.caption)
          .text_color(t.dim)
          .child(status.prs.length ? "PR may be stale" : "PR unavailable"),
      );
  }
  // ── Expanded/compact rows and sidebar rendering ──────────────────────────

  row(r, t) {
    const { w, i, g, rails } = r;
    const status = this.checkoutStatus(w);
    const hasPRLine = Boolean(status?.error);
    const stacked = this.prLines(w);
    // One row is lit: under the lists view, the focused agent beneath takes it.
    const lit = w.active && !this.quiet?.(w);
    const wrapped = this.wraps(r);
    const row = v_flex()
      .relative()
      .id(`space-${w.id}`)
      .px(8)
      .when(!wrapped, (el) => el.h(rowHeight({ rails }) + (hasPRLine ? 22 : 0) + STACK_LINE * stacked.length))
      .when(wrapped, (el) => el.min_h(rowHeight({ rails })).py(5))
      .flex_none()
      .justify_center()
      .rounded(6)
      .when(lit, (el) => el.bg(t.selected))
      .when(!lit, (el) => el.hover((s) => s.bg(t.hover)))
      // The active space keeps a bar at its left even when an agent beneath has the fill.
      .when(w.active, (el) => el.child(this.activeBar(t)))
      .when(this.pressed === i && this.over !== i, (el) => el.opacity(0.5))
      .when(isArchiving(w.id), (el) => el.opacity(0.4))
      .on_mouse_down("right", () => this.menu(w))
      .child(wrapped ? this.wrappedTitle(r, t) : this.rowTitle(r, t))
      .when(hasPRLine, (el) => el.child(this.prLine(w, t, rails.length > 0)))
      .children(this.stackLines(r, stacked, t))
      // Open beneath a wrapped name, or with PR or stack lines under its title, the line
      // from its chevron (centred at the row's 8px padding plus half its 15px width, where
      // the rows beneath draw their rails) runs down past the extra lines to them.
      .when((wrapped || hasPRLine || stacked.length > 0) && Boolean(this.opened?.(w)), (el) =>
        el.child(
          div()
            .absolute()
            .left(15)
            // An unwrapped title keeps an ordinary row's height at the top.
            .top(wrapped ? 5 + NAME_LINE : rowHeight({ rails }))
            .bottom(0)
            .border_l(0.5)
            .border_color(t.input),
        ),
      );
    if (this.pressed !== null && this.over === i && this.pressed !== i)
      row.child(this.dropLine(i, t));
    const dragged = this.withDragging(row, w, i);
    // Nested under the lists view, a row hangs from its main space's or group's line.
    if (!(rails.length && this.under)) return dragged;
    // A wrapped row's height comes from its text, which flex stretching doesn't wait
    // for: its rails would stop a line down. Pinned to its top and bottom, they reach.
    if (wrapped)
      return div()
        .relative()
        .w_full()
        .min_w(0)
        .child(dragged.ml(20 * rails.length))
        .children(rails.map((k, n) => Rail(k, 13).absolute().top(0).bottom(0).left(20 * n)));
    return h_flex()
      .w_full()
      .min_w(0)
      .children(rails.map((k) => Rail(k, 13)))
      .child(dragged.flex_1().min_w(0));
  }

  // A closed pinned space, in its place; a click opens it again where it was. Dim only
  // when nothing is beneath it: holding child spaces or worktrees, it still reads as in use.
  closedRow(r, t) {
    const { w, rails } = r;
    const row = h_flex()
      .id(`space-${w.id}`)
      .px(8)
      .h(rowHeight({ rails }))
      .flex_none()
      .gap(7)
      .items_center()
      .rounded(6)
      .hover((s) => s.bg(t.hover))
      .on_mouse_down("right", () => this.menu(w))
      .when(rails.length > 0 && !this.under, (el) => el.pl(8 + 22 * rails.length))
      // The fold control and rolled-up status stay full strength: they're for what's beneath.
      .children(this.leading?.(w) ?? [])
      // Only the name reopens it, so folding what's beneath doesn't.
      .child(
        h_flex()
          .id(`space-reopen-${w.id}`)
          .flex_1()
          .min_w(0)
          .gap(7)
          .items_center()
          .when(!r.kids, (el) => el.opacity(0.5))
          .cursor_pointer()
          .tooltip(`Closed. Click to reopen${w.folder ? ` in ${w.folder}` : ""}`)
          .on_click((_e, cx) => this.reopen(w, cx))
          .child(this.avatar(w, t))
          .child(div().flex_1().min_w(0).truncate().text_color(r.kids ? t.foreground : t.muted).child(w.name)),
      )
      .children(this.trailing?.(w) ?? []);
    if (!(rails.length && this.under)) return row;
    return h_flex()
      .w_full()
      .min_w(0)
      .children(rails.map((k) => Rail(k, 13)))
      .child(row.flex_1().min_w(0));
  }

  closedCompact({ w }, t) {
    return h_flex()
      .id(`space-${w.id}`)
      .h(26)
      .flex_none()
      .justify_center()
      .items_center()
      .hover((s) => s.bg(t.hover))
      .tooltip(`${w.name} (closed). Click to reopen`)
      .on_click((_e, cx) => this.reopen(w, cx))
      .child(div().text_color(t.dim).opacity(0.5).child([...w.name][0]?.toUpperCase() ?? "?"));
  }

  reopen(w, cx) {
    cx.spawn(async (cx) => {
      try {
        await reopenPinned(w.id, cx);
      } catch (e) {
        console.warn(`my-sidebar pins: ${e.message}`);
      }
    });
  }

  activeBar(t) {
    return div().absolute().left(0).top(5).bottom(5).w(3).rounded(2).bg(t.accent);
  }

  // Where the dragged space would land.
  dropLine(i, t) {
    return div()
      .absolute()
      .left(0)
      .right(0)
      .h(2)
      .bg(t.accent)
      .when(this.pressed < i, (line) => line.bottom(0))
      .when(this.pressed > i, (line) => line.top(0));
  }

  // Press to select or start a drag; spaces only move within their machine.
  withDragging(row, w, i) {
    return row
      .on_mouse_down("left", () => {
        this.pressed = i;
        this.over = i;
      })
      .on_mouse_move((_e, cx) => {
        const source = spaces()[this.pressed];
        const over = source && (source.machine ?? null) === (w.machine ?? null) ? i : null;
        if (this.pressed !== null && this.over !== over) {
          this.over = over;
          cx.notify();
        }
      })
      .on_mouse_up("left", (_e, cx) => {
        const from = this.pressed;
        const over = this.over;
        this.pressed = null;
        this.over = null;
        if (from !== null && over === i && from !== i)
          run("space.move", { id: spaces()[from].id, index: i + 1 });
        else if (from === i) run("space.select", { id: w.id });
        cx.notify();
      });
  }

  // How far in a row's name starts: its tree indent, fold control and icon.
  nameIndent(r) {
    const indent = r.rails.length > 0 && !this.under ? 22 * r.rails.length : 0;
    return indent + this.iconsWidth(r) + 7;
  }

  // The fold control and icon in front of a name, gaps between them included.
  iconsWidth({ worktree }) {
    const fold = this.leading ? 15 - 4 + 7 : 0;
    return fold + (worktree ? 13 : 18);
  }

  // Whether the name is too long for one line beside the branch and PR: then it wraps
  // in full, and the branch and PR go on a line beneath it (wrappedTitle).
  wraps(r) {
    const { w, g, rails } = r;
    if (!this.width) return false;
    // The list's padding and scrollbar, the row's padding, and rails drawn outside it.
    const outside = 16 + 10 + 16 + (rails.length && this.under ? 20 * rails.length : 0);
    const room = this.width - outside - this.nameIndent(r);
    const pr = !isArchiving(w.id) && !this.prLines(w).length && this.checkoutPRs(w)[0];
    const beside =
      (isArchiving(w.id) ? 80 : 0) +
      (pr ? 13 + 3 + textWidth(`#${pr.number} ✓`, TEXT.caption) + 7 : 0) +
      (this.trailing?.(w)?.length ? 17 : 0) +
      (w.active && g?.ahead > 0 ? 34 : 0) +
      (w.active && g?.behind > 0 ? 34 : 0);
    return !fitsBeside(w.name, TEXT.body, room, beside);
  }

  // A long name in full over as many lines as it takes, with the folded status at its
  // right; ahead/behind and other badges beneath it, lined up with the name.
  wrappedTitle(r, t) {
    const { w, g, rails, worktree } = r;
    const trailing = this.trailing?.(w) ?? [];
    const tail = this.gitTail(g, w.active, t, w, false);
    return v_flex()
      .w_full()
      .min_w(0)
      .gap(2)
      .child(
        h_flex()
          .w_full()
          .min_w(0)
          .gap(7)
          .items_start()
          .when(rails.length > 0 && !this.under, (el) => el.pl(22 * rails.length))
          // Sized explicitly: beside wrapping text, flex layout squeezed it to nothing.
          .child(
            h_flex()
              .h(NAME_LINE)
              .w(this.iconsWidth(r))
              .min_w(this.iconsWidth(r))
              .flex_none()
              .gap(7)
              .items_center()
              .children(this.leading?.(w) ?? [])
              .when(worktree, (el) => el.child(Icon("branch", 13).text_color(t.dim)))
              .when(!worktree, (el) => el.child(this.avatar(w, t))),
          )
          .child(
            div()
              .id(`space-name-${w.id}`)
              .flex_1()
              .min_w(0)
              .whitespace_normal()
              .line_height(`${NAME_LINE}px`)
              .text_color(t.foreground)
              .tooltip(this.spaceTip(w, g))
              .child(this.spaceName(w, t, true)),
          )
          .when(trailing.length > 0, (el) =>
            el.child(h_flex().h(NAME_LINE).flex_none().gap(5).items_center().children(trailing)),
          ),
      )
      .child(
        h_flex()
          .w_full()
          .min_w(0)
          .gap(7)
          .items_center()
          .pl(this.nameIndent(r))
          .child(div().flex_1().min_w(0))
          .child(tail),
      );
  }

  rowTitle({ w, g, rails, worktree }, t) {
    // Deep rows are narrow: the name and branch give way so the PR and fold stay in view.
    return h_flex()
      .w_full()
      .min_w(0)
      .gap(7)
      .items_center()
      .when(rails.length > 0 && !this.under, (el) => el.pl(22 * rails.length))
      // `leading`, set by the lists view, puts the fold control first, as groups have it.
      .children(this.leading?.(w) ?? [])
      .when(worktree, (el) => el.child(Icon("branch", 13).text_color(t.dim)))
      .when(!worktree, (el) => el.child(this.avatar(w, t)))
      // Whole: a name that wouldn't fit beside what shares its line wraps instead (wraps).
      // Its branch, folder and the like are in its tooltip (spaceTip).
      .child(
        div()
          .id(`space-name-${w.id}`)
          .flex_none()
          .text_color(t.foreground)
          .tooltip(this.spaceTip(w, g))
          .child(this.spaceName(w, t, false)),
      )
      .child(div().flex_1().min_w(0))
      .child(this.gitTail(g, w.active, t, w));
  }

  // The name, its "#1098"s Cmd-clicking open that issue or PR in the space's repo:
  // its PR's, else its first GitHub remote. Laid out word by word only when it has
  // one, a space's width apart, wrapping at words in a wrapped title.
  spaceName(w, t, wrap) {
    const name = w.name;
    if (!name.includes("#")) return name;
    const repository = this.checkoutPRs(w)[0]?.repository ?? this.prObserver.repositories.get(checkoutKey(w, this.panes()))?.[0];
    if (!repository || !new RegExp(ISSUE_REF.source).test(name)) return name;
    const words = name.split(/\s+/).filter(Boolean).map((word, i) => {
      const parts = [];
      let at = 0;
      for (const m of word.matchAll(ISSUE_REF)) {
        if (m.index > at) parts.push(word.slice(at, m.index));
        parts.push(this.issueRef(w, repository, m[1], `${i}-${m.index}`, t));
        at = m.index + m[0].length;
      }
      if (at < word.length) parts.push(word.slice(at));
      return h_flex().flex_none().children(parts);
    });
    return h_flex()
      .min_w(0)
      .gap_x(textWidth(" ", TEXT.body))
      .when(wrap, (el) => el.flex_wrap())
      .children(words);
  }

  issueRef(w, repository, number, at, t) {
    const url = `https://github.com/${repository}/issues/${number}`;
    const shortcut = window().platform === "macos" ? "Cmd" : "Ctrl";
    return div()
      .id(`space-issue-link-${w.id}-${at}`)
      .cursor_pointer()
      .hover((s) => s.underline())
      .tooltip(`${repository}#${number}\n${url}\n${shortcut}-click to open`)
      .on_mouse_down("left", (event, cx) => {
        if (!this.isPRLinkClick(event)) return;
        cx.stop_propagation();
        this.pressed = null;
        this.over = null;
      })
      .on_mouse_up("left", (event, cx) => {
        if (this.isPRLinkClick(event)) cx.stop_propagation();
      })
      .on_click((event, cx) => {
        if (!this.isPRLinkClick(event)) return;
        cx.stop_propagation();
        cx.open_url(url);
      })
      .child(`#${number}`);
  }

  // The home tile for my home folder's space, else the repo's favicon from its main
  // branch when it has one (git/favicons.js), else its
  // first letter on the space's color, which also stands in while the image loads.
  avatar(w, t) {
    return avatarTile(w.name, (shared("space.colors") ?? {})[w.id], this.avatarIcon(w), t);
  }

  avatarIcon(w) {
    return this.isHomeSpace(w) ? HOME_AVATAR : favicons.path(this.git[checkoutKey(w, this.panes())]?.repo);
  }

  // A local space in my home folder: where scratch spaces gather.
  // Hovering a space's name: where it is and what its checkout is doing, one fact a line.
  spaceTip(w, g) {
    const [machine, folder] = JSON.parse(checkoutKey(w, this.panes()));
    const lines = [];
    if (folder) lines.push(tildePath(folder, machine));
    if (machine) lines.push(`On ${machine}`);
    if (g) {
      lines.push(g.linked ? `${g.name} · worktree` : g.name);
      const branch = g.branch === "(detached)" || !g.branch ? "detached HEAD" : g.branch;
      const sync = [g.ahead ? `${g.ahead} ahead` : "", g.behind ? `${g.behind} behind` : ""].filter(Boolean).join(", ");
      lines.push(`Branch: ${branch}${sync ? ` (${sync})` : ""}`);
      if (g.dirty) lines.push(`${g.dirty} uncommitted ${g.dirty === 1 ? "change" : "changes"}`);
    }
    const key = checkoutKey(w, this.panes());
    const prs = this.prObserver.entries.get(key)?.prs ?? [];
    const issues = [...new Set([...(this.prObserver.issues.get(key) ?? []), ...prs.flatMap((pr) => pr.closes ?? [])])];
    if (issues.length) lines.push(`Issues: ${issues.join(", ")}`);
    return lines.join("\n") || w.name;
  }

  isHomeSpace(w) {
    if (w.machine) return false;
    const folder = spaceFolder(w, this.panes())?.replace(/\/+$/, "");
    return folder === "~" || folder === home().replace(/\/+$/, "");
  }

  compact({ w, i }, t) {
    const ready = this.ready?.get(w.id);
    const badge = ready ? this.readyBadge(w, ready, t, true) : this.prBadge(w, t, true);
    return h_flex()
      .id(`space-${w.id}`)
      .h(26)
      .flex_none()
      .justify_center()
      .gap(4)
      .when(w.active, (el) => el.bg(t.raised))
      .hover((s) => s.bg(t.hover))
      .on_click(() => run("space.select", { id: w.id }))
      .child(
        div()
          .text_color(w.active ? t.foreground : t.muted)
          .child(String(i + 1)),
      )
      .when(Boolean(badge), (el) => el.child(badge))
      .when(!badge, (el) => el.child(div().text_color(tone(t, w.status)).child(glyph(w.status))));
  }

  // Share avatar colors with Herdr's own space menus. Do this during data
  // synchronization, never render: setShared itself schedules a redraw.
  updateColors(sp) {
    const palette = ["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"];
    const ids = new Set(sp.map((p) => p.id));
    const kept = Object.fromEntries(
      Object.entries(shared("space.colors") ?? {}).filter(([id]) => ids.has(id)),
    );
    let changed = Object.keys(kept).length !== Object.keys(shared("space.colors") ?? {}).length;
    for (const p of sp) {
      if (kept[p.id] || p.name === "~") continue;
      const uses = (c) => Object.values(kept).filter((v) => v === c).length;
      kept[p.id] = palette.reduce((best, c) => (uses(c) < uses(best) ? c : best));
      changed = true;
    }
    if (changed) setShared("space.colors", kept);
  }

  collapsed() {
    return (this.width ?? findNode(layout(), "sidebar")?.size?.px ?? Infinity) < 160;
  }

  render() {
    const t = theme();
    const collapsed = this.collapsed();
    return v_flex()
      .id("better-sidebar-root")
      .size_full()
      .min_h(0)
      .bg(t.chrome)
      .text_size(TEXT.body)
      .on_size_change((size, cx) => this.resized(size, cx))
      .child(this.header(t, collapsed))
      .child(this.body(t, collapsed));
  }

  resized(size, cx) {
    const wasCollapsed = (this.width ?? Infinity) < 160;
    this.width = size.width;
    if (wasCollapsed !== this.width < 160) cx.notify();
  }

  newSpaceButton() {
    return IconButton({
      id: "space-new",
      icon: "plus",
      label: "New space",
      iconSize: 14,
      muted: true,
      onClick: () => run("space.new"),
    });
  }

  header(t, collapsed) {
    return h_flex()
      .h(31)
      .pl(16)
      .pr(10)
      .items_center()
      .justify_between()
      .text_size(TEXT.label)
      .text_color(t.dim)
      .when(!collapsed, (el) => el.child("Spaces"))
      .child(this.newSpaceButton());
  }

  // Before drawing, a row the breadcrumb asked for: its machine, the spaces above it
  // rolled up in the lists view, and the groups holding it or them unfold, so it's drawn.
  revealAsked() {
    const ask = shared(REVEAL_KEY);
    if (!(ask?.at > this.revealAsk)) return null;
    this.revealAsk = ask.at;
    const path = Array.isArray(ask.path) ? ask.path : [];
    if (ask.machine && this.folded.delete(ask.machine))
      localStorage.setItem("machines.folded", JSON.stringify([...this.folded]));
    const sp = spaces();
    for (const id of path.slice(0, -1)) {
      const w = sp.find((s) => s.id === id);
      if (w) this.unroll?.(w);
    }
    // A folded group hides the groups inside it: unfold until none on the way is folded.
    const wanted = new Set(path);
    for (let pass = 0; pass < 8; pass++) {
      const folded = this.ordered().filter((r) => r.group?.folded && r.group.rows.some((k) => wanted.has(k.w.id)));
      if (!folded.length) break;
      for (const r of folded) this.groupFolds[r.group.id] = false;
    }
    localStorage.setItem("groups.folds", JSON.stringify(this.groupFolds));
    return ask;
  }

  body(t, collapsed) {
    const ask = collapsed ? null : this.revealAsked();
    const above = this.above?.() ?? [];
    const list = this.grouped(t, collapsed);
    const asked = ask && this.rowAt.get(ask.key);
    if (asked !== undefined && asked !== null) this.scroll.scroll_to_item(above.length + asked);
    // Bring the active space into view when it, or its place in the list, changes; a
    // row already in view stays put (from Herdr 0.1.16's spaces mod).
    const at = this.activeAt >= 0 ? above.length + this.activeAt : -1;
    const active = spaces().find((s) => s.active)?.id;
    if (active !== this.revealed || at !== this.revealedAt) {
      this.revealed = active;
      this.revealedAt = at;
      if (at >= 0) this.scroll.scroll_to_item(at);
    }
    return v_flex()
      .id("spaces-list")
      .flex_1()
      .min_h(0)
      .px(8)
      .pb(14)
      .overflow_y_scrollbar()
      .mode("always")
      .track_scroll(this.scroll)
      // A block above growing, or the window resizing, shrinks the list and can push the active space out.
      .on_size_change((_size, cx) => {
        if (this.revealedAt >= 0) {
          this.scroll.scroll_to_item(this.revealedAt);
          cx.notify();
        }
      })
      .on_mouse_up("left", (_e, cx) => {
        this.pressed = null;
        cx.notify();
      })
      .children(above)
      .children(list);
  }
}
