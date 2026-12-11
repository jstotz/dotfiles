// Getting your attention when Micro answers after you've moved on. Claude Code
// reports Micro's terminal "done" when a turn ends while you aren't looking at
// it, and "blocked" while it waits on you (a permission prompt or a choice).
// On either, this reads the reply from Micro's transcript, toasts its headline
// (a click summons Micro), and keeps it unread until you look: shared as
// UNREAD for the sidebar footer's pill, and as the Dock badge. Opening Micro
// (its terminal taking the keyboard) clears both. Its status alone can't say
// so: peeking at a terminal doesn't count as looking, so it stays "done".
//
// Questions are louder than answers: the blocked sound and a warning toast. A
// reply counts as a question when its last line ends in "?", which Micro's
// prompt (~/.config/herdr/micro/AGENTS.md) asks it to keep to.
import { exec, focused, home, notify, playSound, setBadge, setShared, shared, terminals } from "herdr";

export const UNREAD = "micro.unread";

const NAME = "micro";
const MAX = 160;
const transcripts = () => `${home()}/.claude/projects/${`${home()}/.config/herdr/micro`.replace(/[^A-Za-z0-9]/g, "-")}`;

let seen = null;

// Call from render: terminals() and focused() are live, so this runs on every
// status and focus change.
export function watch() {
  const term = terminals().find((x) => x.name === NAME && x.state === "live");
  const status = term ? (term.status ?? "idle") : "off";
  if (term && focused()?.terminal === term.address) clear();
  if (status === seen) return;
  const first = seen === null;
  seen = status;
  if (status !== "done" && status !== "blocked") return clear();
  // After a reload, keep what was already unread rather than toasting it again.
  if (first) return restore();
  announce(term, status).catch((e) => console.warn(`micro attention: ${e.message ?? e}`));
}

async function announce(term, status) {
  const entries = await recent(term);
  if (seen !== status || focused()?.terminal === term.address) return; // you looked while it was being read
  const n = status === "blocked" ? waiting(entries) : reply(entries);
  setShared(UNREAD, { ...n, at: Date.now() });
  setBadge(n.kind === "answer" ? "1" : "?");
  const loud = n.kind !== "answer";
  playSound(loud ? "blocked" : "done");
  notify({
    title: { answer: "Micro replied", question: "Micro asks", blocked: "Micro needs you" }[n.kind],
    body: n.headline,
    level: loud ? "warning" : "info",
    timeout: loud ? 20000 : 10000,
    action: { name: "micro.show" },
  });
}

function clear() {
  if (!shared(UNREAD)) return;
  setShared(UNREAD, null);
  setBadge(null);
}

function restore() {
  const n = shared(UNREAD);
  setBadge(n ? (n.kind === "answer" ? "1" : "?") : null);
}

// The transcript's last entries, oldest first. Micro's session is the one its
// terminal was revived with, else the newest. The status can land just before
// the turn's last message is written, so wait briefly for it to end in text or
// a pending tool call.
async function recent(term) {
  const script = 'f="$1/$2.jsonl"; [ -n "$2" ] && [ -f "$f" ] || f=$(ls -t "$1"/*.jsonl 2>/dev/null | head -n 1); [ -n "$f" ] && tail -n 80 "$f"';
  let entries = [];
  for (let i = 0; i < 6; i++) {
    const r = await exec("/bin/sh", ["-c", script, "sh", transcripts(), term.labels?.["revive.session"] ?? ""]);
    entries = r.stdout.split("\n").flatMap((line) => {
      try { return line ? [JSON.parse(line)] : []; } catch { return []; }
    });
    const last = entries.findLast((e) => e.type === "assistant" || e.type === "user");
    if (last?.type === "assistant") break;
    await exec("/bin/sleep", ["0.25"]);
  }
  return entries;
}

const blocks = (e) => (Array.isArray(e.message?.content) ? e.message.content : []);
const prompt = (e) => e.type === "user" && !blocks(e).some((b) => b.type === "tool_result");

// The turn's final text: its headline, and whether it ends on a question.
function reply(entries) {
  for (let i = entries.length - 1; i >= 0 && !prompt(entries[i]); i--) {
    const text = blocks(entries[i]).findLast((b) => b.type === "text")?.text;
    if (entries[i].type !== "assistant" || !text?.trim()) continue;
    const lines = text.split("\n").map(plain).filter(Boolean);
    const ask = lines.at(-1).endsWith("?");
    return { kind: ask ? "question" : "answer", headline: clip(ask ? lines.at(-1) : lines[0]) };
  }
  return { kind: "answer", headline: "Its turn ended." };
}

// What it's blocked on: a question it asked, or the tool waiting for approval.
function waiting(entries) {
  const call = entries.flatMap(blocks).findLast((b) => b.type === "tool_use");
  const q = call?.name === "AskUserQuestion" ? call.input?.questions?.[0]?.question : null;
  const headline = q ? q : call ? `Waiting for approval to use ${call.name}.` : "Waiting on you.";
  return { kind: "blocked", headline: clip(plain(headline)) };
}

// A line as plain text: no list markers, headings, emphasis or code ticks.
const plain = (s) => s.replace(/^\s*(?:[-*+>]|\d+\.|#+)\s+/, "").replace(/\*\*|__|`/g, "").trim();
const clip = (s) => (s.length > MAX ? `${s.slice(0, MAX - 1)}…` : s);
