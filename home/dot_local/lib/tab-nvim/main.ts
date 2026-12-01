// tab-nvim: lets an agent show files in the Neovim beside it in its Herdr tab
// and drive that Neovim over its RPC socket (never by typing keys into it).
//
// The tab's Neovim is, in order: the herdr-nvim pane (My Files / cmd-e, the
// tab's persistent daemon) when it is shown; a plain `nvim` running in another
// pane of the tab; otherwise the herdr-nvim pane, opened by `herdr-nvim open`
// (which starts the tab's daemon and splits it in beside the agent).
// The skill that tells agents to use this is ~/.agents/skills/tab-nvim.

import { mkdtempSync, readdirSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir, userInfo } from "node:os";
import { basename, join, relative, resolve } from "node:path";

const HERDR_NVIM = `${process.env.HOME}/.local/share/herdr-nvim/bin/herdr-nvim`;

const USAGE = `usage: tab-nvim [--tab <tab>] <command> [args]

  where                         the tab's Neovim as JSON (kind, pane, socket, file)
  open [--focus] <loc>...       open files, each <path>[:line[:col]]; the last stays shown
  qf [--title T] [<loc>...]     load locations ("<path>:<line>[:<col>][: text]", or
                                stdin, one per line) into the quickfix list and jump to the first
  diff [--base <ref>] [<path>]  review the branch against its PR's target (gh; fetched first),
                                or origin's default branch, in CodeDiff; <path> narrows it to one file
  toggle                        switch between the diff and the file under its cursor, at that line
  cmd <ex command>              run an Ex command; prints its output
  lua <code>                    run a Lua chunk; prints its return value as JSON
  focus                         give the Neovim pane the keyboard

Without a Neovim in the tab, open and qf split the tab's herdr-nvim pane in;
cmd, lua and focus fail (open a file first).
--tab targets another tab (default: the one holding $HC_TERMINAL_ID).`;

// ---- pure parts (tested in tests/tab-nvim.test.ts) ----

export type Loc = { path: string; line?: number; col?: number; text?: string };

/** `a/b.ts`, `a/b.ts:12`, `a/b.ts:12:3`, with an optional `: text` after. */
export function parseLoc(spec: string): Loc {
  const m = spec.match(/^(.*?):(\d+)(?::(\d+))?(?::\s?(.*))?$/s);
  if (!m || !m[1]) return { path: spec };
  const loc: Loc = { path: m[1], line: Number(m[2]) };
  if (m[3]) loc.col = Number(m[3]);
  if (m[4]) loc.text = m[4];
  return loc;
}

/** herdr-nvim's socket for a tab (`state::tab_key`, app host): each id over
 * 16 characters cut to 12, joined with `_`. */
export function tabSocket(space: string, tab: string, base: string): string {
  const key = [space, tab].map((s) => (s.length > 16 ? s.slice(0, 12) : s)).join("_");
  return join(base, "herdr-nvim", "app", `${key}.sock`);
}

export type Term = {
  terminal: string;
  pane: string;
  labels?: Record<string, string>;
  argv?: string[]; // the foreground program's
  pid?: number; // the foreground program's
};

export type Found =
  | { kind: "herdr-nvim"; terminal: string; pane: string; socket?: string }
  | { kind: "nvim"; terminal: string; pane: string; pid?: number; listen?: string };

function flagValue(argv: string[], flag: string): string | undefined {
  const i = argv.indexOf(flag);
  return i >= 0 ? argv[i + 1] : undefined;
}

/** The tab's Neovim among its terminals: the shown herdr-nvim pane first,
 * then a plain nvim (not a remote UI or headless server of something else). */
export function pickNvim(terms: Term[]): Found | null {
  for (const t of terms) {
    if (t.labels?.["herdr-nvim.sidebar"]) {
      const socket = t.argv ? flagValue(t.argv, "--server") : undefined;
      return { kind: "herdr-nvim", terminal: t.terminal, pane: t.pane, socket };
    }
  }
  for (const t of terms) {
    const argv = t.argv ?? [];
    if (!argv[0] || basename(argv[0]) !== "nvim") continue;
    if (argv.includes("--remote-ui") || argv.includes("--headless") || argv.includes("--embed")) continue;
    return { kind: "nvim", terminal: t.terminal, pane: t.pane, pid: t.pid, listen: flagValue(argv, "--listen") };
  }
  return null;
}

/** A Lua long-bracket string literal holding `s` exactly. */
export function luaString(s: string): string {
  let eq = "";
  // `]` at the end would run into the closing bracket.
  while (s.includes(`]${eq}]`) || s.endsWith(`]${eq}`)) eq += "=";
  // A leading newline right after `[[` is dropped by Lua: add one to keep it.
  return `[${eq}[\n${s}]${eq}]`;
}

/** Lua that loads `items` as the quickfix list and shows the first. */
export function quickfixLua(items: Loc[], title: string): string {
  const list = items.map((i) => ({ filename: resolve(i.path), lnum: i.line ?? 1, col: i.col ?? 1, text: i.text ?? "" }));
  return `
local items = vim.json.decode(${luaString(JSON.stringify(list))})
vim.fn.setqflist({}, " ", { title = ${luaString(title)}, items = items })
vim.cmd("botright copen")
vim.cmd("cfirst")
vim.cmd("normal! zz")
return #items`;
}

/** Lua that opens `loc` in the current window (as `--remote`'s `drop`) and
 * puts the cursor on its line. */
export function openLua(loc: Loc): string {
  const path = resolve(loc.path);
  return `
local path = ${luaString(path)}
local win = vim.api.nvim_get_current_win()
if vim.bo.buftype ~= "" then vim.cmd("wincmd p") end
vim.cmd("drop " .. vim.fn.fnameescape(path))
${loc.line ? `pcall(vim.api.nvim_win_set_cursor, 0, { ${loc.line}, ${Math.max((loc.col ?? 1) - 1, 0)} })
vim.cmd("normal! zz")` : ""}
return vim.api.nvim_buf_get_name(0)`;
}

/** Lua that shows `<base>...` (merge base to the working tree, so local work
 * counts) in CodeDiff: the whole branch through review.nvim (its comments
 * keep working), reusing a tab that already shows it, or one file. */
export function diffLua(root: string, base: string, branch: string | undefined, path?: string): string {
  return `
local root, base, branch, path = ${luaString(root)}, ${luaString(base)}, ${luaString(branch ?? "")}, ${path ? luaString(path) : "nil"}
local lifecycle = require("codediff.ui.lifecycle")
if not path then
  for _, tab in ipairs(vim.api.nvim_list_tabpages()) do
    local s = lifecycle.get_session(tab)
    if s and s.git_root == root and vim.t[tab].tab_nvim_diff == base then
      vim.api.nvim_set_current_tabpage(tab)
      return "reused"
    end
  end
end
local before = vim.api.nvim_get_current_tabpage()
vim.cmd("cd " .. vim.fn.fnameescape(root))
if path then
  vim.cmd("CodeDiff " .. base .. "... -- " .. vim.fn.fnameescape(path))
elseif branch ~= "" then
  require("review").open_branch(branch, base)
else
  vim.cmd("CodeDiff " .. base .. "...")
end
-- CodeDiff builds its tab asynchronously: tag it once it is there.
local tries = 0
local function tag()
  tries = tries + 1
  local tab = vim.api.nvim_get_current_tabpage()
  if tab ~= before and lifecycle.get_session(tab) then
    vim.t[tab].tab_nvim_diff = path and (base .. " -- " .. path) or base
  elseif tries < 100 then
    vim.defer_fn(tag, 100)
  end
end
tag()
return "opening"`;
}

/** From a CodeDiff tab: the working-tree file under its cursor, at that line,
 * in the last tab that isn't a diff. From anywhere else: the last diff tab,
 * on the current file when the diff lists it. */
export const TOGGLE_LUA = `
local lifecycle = require("codediff.ui.lifecycle")
local function is_diff(tab) return lifecycle.get_session(tab) ~= nil end
local cur = vim.api.nvim_get_current_tabpage()
local tabs = vim.api.nvim_list_tabpages()
if is_diff(cur) then
  local _, win = lifecycle.get_windows(cur)
  if not (win and vim.api.nvim_win_is_valid(win)) then win = vim.api.nvim_get_current_win() end
  local buf = vim.api.nvim_win_get_buf(win)
  local file, line = vim.api.nvim_buf_get_name(buf), vim.api.nvim_win_get_cursor(win)[1]
  local ok = vim.bo[buf].buftype == "" and vim.uv.fs_stat(file) ~= nil
  local dest
  local prev = vim.fn.tabpagenr("#")
  if prev > 0 and not is_diff(tabs[prev]) then dest = tabs[prev] end
  if not dest then for _, t in ipairs(tabs) do if not is_diff(t) then dest = t break end end end
  if dest then vim.api.nvim_set_current_tabpage(dest) else vim.cmd("tabnew") end
  if ok then
    if vim.bo.buftype ~= "" then vim.cmd("wincmd p") end
    -- edit, not drop: drop would jump back to the diff window showing it.
    vim.cmd("edit " .. vim.fn.fnameescape(file))
    pcall(vim.api.nvim_win_set_cursor, 0, { line, 0 })
    vim.cmd("normal! zz")
  end
  return { view = "file", path = ok and file or vim.api.nvim_buf_get_name(0), line = ok and line or nil }
end
local file = vim.api.nvim_buf_get_name(0)
local dest
local prev = vim.fn.tabpagenr("#")
if prev > 0 and is_diff(tabs[prev]) then dest = tabs[prev] end
if not dest then for _, t in ipairs(tabs) do if is_diff(t) then dest = t end end end
if not dest then return { view = "none", hint = "no diff open; run tab-nvim diff" } end
vim.api.nvim_set_current_tabpage(dest)
return { view = "diff", from = file }`;

// ---- the live window ----

function run(argv: string[], input?: string): { code: number; out: string; err: string } {
  const p = Bun.spawnSync(argv, { stdin: input === undefined ? "ignore" : Buffer.from(input) });
  return { code: p.exitCode ?? 1, out: p.stdout.toString(), err: p.stderr.toString() };
}

function json(argv: string[]): any {
  const r = run(argv);
  if (r.code !== 0) throw new Error(`${argv.join(" ")}: ${(r.err || r.out).trim()}`);
  return JSON.parse(r.out);
}

class Failure extends Error {}

/** Stops the command with `message` (printed by the entry point); callers
 * that can carry on without the result catch it. */
function fail(message: string): never {
  throw new Failure(message);
}

type Place = { space: string; tab: string; folder?: string; terms: Term[] };

function place(tabArg?: string): Place {
  let tab = tabArg;
  let space: string | undefined;
  const me = process.env.HC_TERMINAL_ID;
  if (!tab) {
    if (!me) fail("not in a Herdr terminal ($HC_TERMINAL_ID unset); pass --tab");
    const labels = json(["hc", "get", me]).labels ?? {};
    tab = labels["herdr.tab"];
    space = labels["herdr.space"];
  }
  const doc = json(["herdr-app", "ls"]);
  for (const s of doc.spaces ?? []) {
    for (const t of s.tabs ?? []) {
      const mine = tab ? t.id === tab : t.terminals?.some((x: any) => x.terminal === me);
      if (!mine) continue;
      if (s.machine) fail(`tab ${t.id} is on machine ${s.machine}; only local tabs are supported`);
      const terms: Term[] = (t.terminals ?? []).map((x: any) => {
        let info: any = {};
        try { info = json(["hc", "get", x.terminal]); } catch {}
        return { terminal: x.terminal, pane: x.pane, labels: info.labels, argv: info.foreground?.argv, pid: info.foreground?.pid };
      });
      return { space: space ?? s.id, tab: t.id, folder: s.folder, terms };
    }
  }
  fail(tab ? `no tab ${tab} in the Herdr window` : `terminal ${me} is not shown in any Herdr tab`);
}

function children(pid: number): number[] {
  const r = run(["pgrep", "-P", String(pid)]);
  return r.out.split("\n").filter(Boolean).map(Number);
}

/** A plain nvim's server: its --listen, or the default `nvim.<pid>.0` of it
 * or its --embed child (the TUI process forwards to an embedded server). */
function plainSocket(found: Extract<Found, { kind: "nvim" }>): string | undefined {
  if (found.listen) return found.listen;
  if (!found.pid) return undefined;
  const pids = [found.pid, ...children(found.pid)];
  const dirs: string[] = [];
  if (process.env.XDG_RUNTIME_DIR) dirs.push(process.env.XDG_RUNTIME_DIR);
  const base = join(tmpdir(), `nvim.${userInfo().username}`);
  try { for (const d of readdirSync(base)) dirs.push(join(base, d)); } catch {}
  for (const pid of pids) for (const d of dirs) {
    const s = join(d, `nvim.${pid}.0`);
    if (existsSync(s)) return s;
  }
  return undefined;
}

function socketBase(): string {
  return process.env.XDG_RUNTIME_DIR || tmpdir();
}

type Target = { found: Found; socket: string };

function target(p: Place): Target | null {
  const found = pickNvim(p.terms);
  if (!found) return null;
  const socket = found.kind === "herdr-nvim"
    ? found.socket ?? tabSocket(p.space, p.tab, socketBase())
    : plainSocket(found);
  if (!socket) fail(`found nvim in pane ${found.pane} but not its server socket; start it with --listen`);
  return { found, socket };
}

/** Runs a Lua chunk in the nvim on `socket`; its return value, JSON-decoded. */
function evalLua(socket: string, code: string): unknown {
  const dir = mkdtempSync(join(tmpdir(), "tab-nvim-"));
  const file = join(dir, "chunk.lua");
  try {
    writeFileSync(file, code);
    const expr = `luaeval('vim.json.encode((function(...) local r = dofile(_A); if r == nil then return vim.NIL end; return r end)())', '${file}')`;
    const r = run(["nvim", "--clean", "--headless", "--server", socket, "--remote-expr", expr]);
    if (r.code !== 0 || /^E\d+:/m.test(r.err)) fail((r.err || r.out).trim() || `nvim exited ${r.code}`);
    const out = r.out.trim();
    return out ? JSON.parse(out) : null;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Opens `loc` with `herdr-nvim open`, which shows the tab's nvim pane
 * (starting its daemon) when it isn't. */
function herdrOpen(p: Place, loc: Loc, focus: boolean): void {
  const spec = loc.line ? `${resolve(loc.path)}:${loc.line}${loc.col ? `:${loc.col}` : ""}` : resolve(loc.path);
  const args = [HERDR_NVIM, "open", "--tab", p.tab, "--space", p.space, ...(focus ? [] : ["--no-focus"]), spec];
  const r = run(args);
  if (r.code !== 0) fail(`herdr-nvim open: ${(r.err || r.out).trim()}`);
  try {
    const notice = JSON.parse(r.out).notice;
    if (notice) console.error(`herdr-nvim: ${notice}`);
  } catch {}
}

/** The tab's Neovim, splitting the herdr-nvim pane in (started in our
 * folder) when the tab has none, and waiting until it answers. */
function ensure(p: Place): Target & { split: boolean } {
  const t = target(p);
  if (t) return { ...t, split: false };
  const ctx = { space: p.space, tab: p.tab, terminal: null, cwd: process.cwd() };
  const r = run([HERDR_NVIM, "toggle", "--state", "open", "--ctx", JSON.stringify(ctx)]);
  if (r.code !== 0) fail(`herdr-nvim toggle: ${(r.err || r.out).trim()}`);
  for (let i = 0; i < 50; i++) {
    const now = target(place(p.tab));
    if (now) {
      try {
        evalLua(now.socket, "return 1");
        return { ...now, split: true };
      } catch (e) {
        if (!(e instanceof Failure)) throw e;
      }
    }
    Bun.sleepSync(100);
  }
  fail("the tab's nvim pane did not start answering within 5s");
}

function git(cwd: string, ...args: string[]): string | undefined {
  const r = run(["git", "-C", cwd, ...args]);
  return r.code === 0 ? r.out.trim() || undefined : undefined;
}

/** `origin/<target>` of the checked-out branch's PR (fetched, so the diff
 * isn't against a stale copy), else origin's default branch. */
function prBase(root: string): string {
  const r = Bun.spawnSync(["gh", "pr", "view", "--json", "baseRefName", "-q", ".baseRefName"], { cwd: root });
  let name = r.exitCode === 0 ? r.stdout.toString().trim() : "";
  if (!name) name = (git(root, "symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD") ?? "").replace(/^origin\//, "");
  if (!name) fail("no PR for this branch and no origin/HEAD; pass --base <ref>");
  run(["git", "-C", root, "fetch", "--quiet", "origin", `+refs/heads/${name}:refs/remotes/origin/${name}`]);
  return `origin/${name}`;
}

function focusPane(pane: string): void {
  json(["herdr-app", "do", "pane.focus", "--pane", pane]);
}

function describe(p: Place): Record<string, unknown> {
  const t = target(p);
  const base = { space: p.space, tab: p.tab };
  if (!t) return { ...base, kind: "none" };
  let file: unknown = null;
  try {
    file = evalLua(t.socket, `local c = vim.api.nvim_win_get_cursor(0)
return { path = vim.api.nvim_buf_get_name(0), line = c[1], modified = vim.bo.modified, cwd = vim.fn.getcwd() }`);
  } catch {}
  return { ...base, kind: t.found.kind, terminal: t.found.terminal, pane: t.found.pane, socket: t.socket, file };
}

function readStdin(): string {
  if (process.stdin.isTTY) return "";
  return require("node:fs").readFileSync(0, "utf8");
}

export function main(argv: string[]): void {
  let tabArg: string | undefined;
  const args = [...argv];
  const ti = args.indexOf("--tab");
  if (ti >= 0) { tabArg = args[ti + 1]; args.splice(ti, 2); }
  const [command, ...rest] = args;
  if (!command || command === "--help" || command === "-h" || command === "help") {
    console.log(USAGE);
    process.exit(command ? 0 : 2);
  }
  const p = place(tabArg);

  switch (command) {
    case "where":
      console.log(JSON.stringify(describe(p), null, 2));
      return;

    case "open": {
      const focus = rest.includes("--focus");
      const locs = rest.filter((a) => a !== "--focus").map(parseLoc);
      if (!locs.length) fail("open: name a file");
      for (const l of locs) if (!existsSync(resolve(l.path))) fail(`no such file: ${l.path}`);
      let t = target(p);
      for (const loc of locs) {
        if (t?.found.kind === "nvim") evalLua(t.socket, openLua(loc));
        else herdrOpen(p, loc, false);
      }
      const now = place(tabArg);
      t = target(now);
      if (focus && t) focusPane(t.found.pane);
      console.log(JSON.stringify(describe(now)));
      return;
    }

    case "qf": {
      let title = "tab-nvim";
      const ti2 = rest.indexOf("--title");
      if (ti2 >= 0) { title = rest[ti2 + 1] ?? title; rest.splice(ti2, 2); }
      const specs = rest.length ? rest : readStdin().split("\n").map((s) => s.trim()).filter(Boolean);
      const parsed = specs.map((spec) => ({ spec, loc: parseLoc(spec) }));
      for (const { spec, loc } of parsed) {
        if (loc.line === undefined) console.error(`tab-nvim: qf: skipped (no :line): ${spec}`);
      }
      const items = parsed.map((x) => x.loc).filter((l) => l.line !== undefined);
      if (!items.length) fail("qf: no <path>:<line> locations given");
      let t = target(p);
      if (!t) {
        herdrOpen(p, items[0], false);
        t = target(place(tabArg));
        if (!t) fail("the tab's nvim pane did not appear");
      }
      const n = evalLua(t.socket, quickfixLua(items, title));
      console.log(JSON.stringify({ items: n, pane: t.found.pane, kind: t.found.kind }));
      return;
    }

    case "cmd": {
      const t = target(p) ?? fail("no Neovim in this tab; open a file first");
      const ex = rest.join(" ");
      const out = evalLua(t.socket, `return vim.api.nvim_exec2(${luaString(ex)}, { output = true }).output`);
      if (out) console.log(out);
      return;
    }

    case "lua": {
      const t = target(p) ?? fail("no Neovim in this tab; open a file first");
      const code = rest.length ? rest.join(" ") : readStdin();
      console.log(JSON.stringify(evalLua(t.socket, code)));
      return;
    }

    case "diff": {
      let base: string | undefined;
      const bi = rest.indexOf("--base");
      if (bi >= 0) { base = rest[bi + 1]; rest.splice(bi, 2); }
      // The repository is ours (where the agent works), not nvim's folder.
      const root = git(process.cwd(), "rev-parse", "--show-toplevel") ?? fail(`${process.cwd()} is not in a Git repository`);
      const t = ensure(p);
      base ??= prBase(root);
      const path = rest[0] ? relative(root, resolve(rest[0])) : undefined;
      const branch = git(root, "symbolic-ref", "--quiet", "--short", "HEAD");
      let opened = evalLua(t.socket, diffLua(root, base, branch, path));
      for (let i = 0; opened === "opening" && i < 50; i++) {
        Bun.sleepSync(100);
        if (evalLua(t.socket, "return vim.t.tab_nvim_diff ~= nil")) opened = "opened";
      }
      if (opened === "opening") fail(`CodeDiff did not open within 5s; see :messages (tab-nvim cmd messages)`);
      // It then renders the first file on a later tick, switching to its tab
      // as it does: wait for that, so a toggle right after isn't undone.
      for (let i = 0; opened === "opened" && i < 30; i++) {
        const shown = evalLua(t.socket, `local l = require("codediff.ui.lifecycle")
local _, m = l.get_windows(vim.api.nvim_get_current_tabpage())
return m ~= nil and vim.api.nvim_win_is_valid(m) and vim.api.nvim_buf_get_name(vim.api.nvim_win_get_buf(m)) ~= ""`);
        if (shown) break;
        Bun.sleepSync(100);
      }
      Bun.sleepSync(200);
      console.log(JSON.stringify({ base, branch, path: path ?? null, view: opened, pane: t.found.pane, split: t.split }));
      return;
    }

    case "toggle": {
      const t = target(p) ?? fail("no Neovim in this tab; open a file or a diff first");
      console.log(JSON.stringify(evalLua(t.socket, TOGGLE_LUA)));
      return;
    }

    case "focus": {
      const t = target(p) ?? fail("no Neovim in this tab; open a file first");
      focusPane(t.found.pane);
      return;
    }

    default:
      console.error(USAGE);
      process.exit(2);
  }
}

if (import.meta.main) {
  try {
    main(process.argv.slice(2));
  } catch (e) {
    if (!(e instanceof Failure)) throw e;
    console.error(`tab-nvim: ${e.message}`);
    process.exit(1);
  }
}
