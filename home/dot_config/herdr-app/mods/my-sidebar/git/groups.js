// Space groups and nesting: named groups of spaces, each with spaces pinned to its
// top, and spaces nested under other spaces. Ungrouped spaces (New) can be pinned too.
// A pinned space stays listed after it closes: the sidebar remembers where it was
// (`saved`) and reopens it there when clicked. Kept in a file rather than shared state
// so agents can change it too, with the herdr-space-group command. A space belongs
// to at most one group and has at most one parent; while nested, it lists in its group
// beneath its parent.
//
// space-groups/groups.json in the app folder:
//   { "groups": [ { "name": "reviews", "spaces": ["sp…"], "pinned": ["sp…"] } ],
//     "parents": { "<child space>": "<parent space>" },
//     "pinned": ["sp…"],                       ungrouped spaces pinned in New
//     "saved": { "sp…": { "name", "named", "folder", "machine" } } }   pinned spaces only
// Group order is the file's order; pinned is a subset of spaces, in pin order.
import { readTextFile, writeTextFile, watchFolder, appHome, shared, setShared, spaces, run } from "herdr";
import * as fs from "fs/promises";

export const DEFAULT_GROUP = "New";
const folder = () => `${appHome()}/space-groups`;
const file = () => `${folder()}/groups.json`;
// How often a loop rereads the file even without a folder change.
const RECHECK_MS = 5000;

function parse(text) {
  let data = {};
  try {
    data = JSON.parse(text ?? "{}") ?? {};
  } catch {
    // A damaged file reads as empty.
  }
  const groups = (Array.isArray(data.groups) ? data.groups : [])
    .filter((g) => g && typeof g.name === "string" && g.name)
    .map((g) => ({
      name: g.name,
      spaces: Array.isArray(g.spaces) ? g.spaces.filter((s) => typeof s === "string") : [],
      pinned: Array.isArray(g.pinned) ? g.pinned.filter((s) => typeof s === "string") : [],
    }));
  const parents = {};
  for (const [child, parent] of Object.entries(data.parents ?? {}))
    if (typeof parent === "string" && parent !== child) parents[child] = parent;
  const pinned = Array.isArray(data.pinned) ? data.pinned.filter((s) => typeof s === "string") : [];
  const saved = {};
  for (const [id, r] of Object.entries(data.saved ?? {}))
    if (r && typeof r === "object" && typeof r.name === "string")
      saved[id] = {
        name: r.name,
        named: r.named !== false,
        folder: typeof r.folder === "string" ? r.folder : null,
        machine: typeof r.machine === "string" ? r.machine : null,
      };
  return prune({ groups, parents, pinned, saved });
}

// Pins in New belong to ungrouped spaces, and only pinned spaces are remembered.
function prune(state) {
  const grouped = new Set(state.groups.flatMap((g) => g.spaces));
  state.pinned = [...new Set(state.pinned)].filter((s) => !grouped.has(s));
  const pins = new Set([...state.pinned, ...state.groups.flatMap((g) => g.pinned)]);
  for (const id of Object.keys(state.saved)) if (!pins.has(id)) delete state.saved[id];
  return state;
}

// Whether `space` is `ancestor` or sits somewhere beneath it.
export function within(parents, space, ancestor) {
  const seen = new Set();
  for (let at = space; at && !seen.has(at); at = parents[at]) {
    if (at === ancestor) return true;
    seen.add(at);
  }
  return false;
}

export class SpaceGroups {
  constructor() {
    this.groups = [];
    this.parents = {};
    this.pinned = []; // ungrouped spaces pinned in New
    this.saved = {}; // pinned space -> { name, named, folder, machine }, to reopen it
    this.text = undefined; // never read: the first reload always applies
  }

  // Reads the file, then rereads it whenever its folder changes, until this copy
  // closes. Every copy runs its own loop: the store is shared by the module, but a
  // copy's tasks end with it, so a loop started once by whichever copy came first
  // (a popup menu, say) would stop watching for everyone when that copy closed.
  //
  // Each turn arms the watch before reading, so a write landing between a wake-up
  // and the next watch (herdr-space-group's .tmp then rename) is still read. The
  // recheck covers a watch Herdr reclaimed for another folder, or no folder yet.
  start(cx) {
    cx.spawn(async (cx) => {
      for (;;) {
        let watch = null;
        try {
          watch = watchFolder(folder());
        } catch {
          // No folder yet: the recheck finds the first group made.
        }
        const woke = watch ? watch.then(() => true, () => false) : Promise.resolve(false);
        await this.reload(cx);
        const recheck = new Promise((resolve) => cx.timer.after(RECHECK_MS, () => resolve(true)));
        // A rejected watch (no folder) waits for the recheck rather than spinning.
        if (!(await Promise.race([woke, recheck]))) await recheck;
        watch?.cancel();
      }
    });
  }

  async reload(cx) {
    const text = await readTextFile(file()).catch(() => null);
    if (text === this.text) return;
    this.text = text;
    ({ groups: this.groups, parents: this.parents, pinned: this.pinned, saved: this.saved } = parse(text));
    // Another copy (a menu) may have read it first: a shared change redraws them all.
    setShared("my-sidebar.groups-rev", (shared("my-sidebar.groups-rev") ?? 0) + 1);
    cx?.notify();
  }

  groupOf(spaceId) {
    return this.groups.find((g) => g.spaces.includes(spaceId)) ?? null;
  }

  isPinned(spaceId) {
    const group = this.groupOf(spaceId);
    return group ? group.pinned.includes(spaceId) : this.pinned.includes(spaceId);
  }

  // Every pinned space, open or closed.
  pinnedIds() {
    return [...this.pinned, ...this.groups.flatMap((g) => g.pinned)];
  }

  names() {
    return this.groups.map((g) => g.name);
  }

  // Applies `change(groups, parents, state)` to a fresh copy of the file and writes it
  // back only if no one else wrote meanwhile; on a clash it rereads and tries again.
  async update(change, cx) {
    await fs.mkdir(folder(), { recursive: true }).catch(() => {});
    for (let attempt = 0; attempt < 5; attempt++) {
      const before = await readTextFile(file()).catch(() => null);
      const state = parse(before);
      change(state.groups, state.parents, state);
      const { groups, parents, pinned, saved } = prune(state);
      const after = JSON.stringify({ groups, parents, pinned, saved }, null, 2) + "\n";
      if (after === before) return;
      try {
        await writeTextFile(file(), after, before);
        this.text = after;
        this.groups = groups;
        this.parents = parents;
        this.pinned = pinned;
        this.saved = saved;
        // The sidebar and its menus are separate copies: a shared change redraws them all.
        setShared("my-sidebar.groups-rev", (shared("my-sidebar.groups-rev") ?? 0) + 1);
        cx?.notify();
        return;
      } catch {
        // Stale snapshot: someone else changed the file. Try again from theirs.
      }
    }
    throw new Error("space groups changed too often to save");
  }

  // Moves a space into `name` (made if new), or out of every group with null.
  assign(spaceId, name, cx) {
    return this.update((groups, _parents, state) => {
      state.pinned = state.pinned.filter((s) => s !== spaceId);
      for (const g of groups) {
        g.spaces = g.spaces.filter((s) => s !== spaceId);
        g.pinned = g.pinned.filter((s) => s !== spaceId);
      }
      if (!name || name === DEFAULT_GROUP) return;
      let group = groups.find((g) => g.name === name);
      if (!group) groups.push((group = { name, spaces: [], pinned: [] }));
      group.spaces.push(spaceId);
    }, cx);
  }

  setPinned(spaceId, pinned, cx) {
    return this.update((groups, _parents, state) => {
      const group = groups.find((g) => g.spaces.includes(spaceId));
      const list = group ? group.pinned : state.pinned;
      const kept = list.filter((s) => s !== spaceId);
      if (pinned) kept.push(spaceId);
      if (group) group.pinned = kept;
      else state.pinned = kept;
    }, cx);
  }

  // Records where open pinned spaces are, so they can come back after closing.
  remember(records, cx) {
    return this.update((_groups, _parents, state) => Object.assign(state.saved, records), cx);
  }

  // A reopened space takes the closed one's place: group, pin, parent and record.
  replace(oldId, newId, cx) {
    return this.update((groups, parents, state) => {
      const swap = (list) => list.map((s) => (s === oldId ? newId : s));
      for (const g of groups) {
        g.spaces = swap(g.spaces);
        g.pinned = swap(g.pinned);
      }
      state.pinned = swap(state.pinned);
      for (const [child, parent] of Object.entries(parents)) {
        if (parent === oldId) parents[child] = newId;
        if (child === oldId) {
          parents[newId] = parents[child];
          delete parents[child];
        }
      }
      if (state.saved[oldId]) state.saved[newId] = state.saved[oldId];
      delete state.saved[oldId];
    }, cx);
  }

  rename(from, to, cx) {
    return this.update((groups) => {
      const group = groups.find((g) => g.name === from);
      if (!group || !to || to === DEFAULT_GROUP) return;
      const into = groups.find((g) => g.name === to);
      if (!into) group.name = to;
      else {
        // Renaming onto an existing group merges the two.
        into.spaces.push(...group.spaces.filter((s) => !into.spaces.includes(s)));
        into.pinned.push(...group.pinned.filter((s) => !into.pinned.includes(s)));
        groups.splice(groups.indexOf(group), 1);
      }
    }, cx);
  }

  // Deleting a group sends its spaces back to New.
  remove(name, cx) {
    return this.update((groups) => {
      const at = groups.findIndex((g) => g.name === name);
      if (at >= 0) groups.splice(at, 1);
    }, cx);
  }

  parentOf(spaceId) {
    return this.parents[spaceId] ?? null;
  }

  // Nests a space under another, or unnests it with null. Refuses a loop.
  nest(spaceId, parentId, cx) {
    return this.update((_groups, parents) => {
      if (!parentId) return void delete parents[spaceId];
      if (within(parents, parentId, spaceId)) throw new Error("a space can't be its own parent or the parent of a space above it");
      parents[spaceId] = parentId;
    }, cx);
  }

  // One step earlier (-1) or later (+1) in the group order.
  move(name, step, cx) {
    return this.update((groups) => {
      const at = groups.findIndex((g) => g.name === name);
      const to = at + step;
      if (at < 0 || to < 0 || to >= groups.length) return;
      [groups[at], groups[to]] = [groups[to], groups[at]];
    }, cx);
  }
}

// Every space-group view in this mod shares one store, so a menu's change shows
// in the sidebar at once.
export const spaceGroups = new SpaceGroups();

const reopening = new Set();

// A menu asks the sidebar to reopen a space (shared { id, at }): a popup's tasks end
// when it closes, the sidebar's don't.
export const REOPEN_KEY = "my-sidebar.reopen";

// Opens a closed pinned space again where it was, in its place in the list.
export async function reopenPinned(id, cx) {
  const saved = spaceGroups.saved[id];
  if (!saved || reopening.has(id) || spaces().some((s) => s.id === id)) return;
  reopening.add(id);
  try {
    const before = new Set(spaces().map((s) => s.id));
    run("space.new", {
      ...(saved.named ? { name: saved.name } : {}),
      ...(saved.folder ? { folder: saved.folder } : {}),
      ...(saved.machine ? { machine: saved.machine } : {}),
    });
    for (let i = 0; i < 50; i++) {
      const made = spaces().filter((s) => !before.has(s.id) && (s.machine ?? null) === saved.machine);
      const added = made.find((s) => s.folder === saved.folder) ?? made[0];
      if (added) {
        // Its tile color comes along to the new id.
        const colors = shared("space.colors") ?? {};
        if (colors[id]) setShared("space.colors", { ...colors, [added.id]: colors[id] });
        return await spaceGroups.replace(id, added.id, cx);
      }
      await cx.sleep(100);
    }
    throw new Error(`${saved.name} didn't reopen`);
  } finally {
    reopening.delete(id);
  }
}
