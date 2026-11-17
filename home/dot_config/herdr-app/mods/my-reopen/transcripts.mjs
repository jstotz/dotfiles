#!/usr/bin/env node
// Summaries of Claude Code sessions for the closed-pane history (history.js):
// `node transcripts.mjs '[{"session":"<uuid>","cwd":"/path"}]'` prints
// {"<uuid>": {title, prompt, reply}}, read from each session's transcript in
// the Claude folder: the title Claude Code gave it (`ai-title`), the last prompt
// (`last-prompt`) and the agent's last text reply. A missing transcript is left out.
import { createReadStream, existsSync, readdirSync } from "node:fs";
import { createInterface } from "node:readline";
import { homedir } from "node:os";
import { join } from "node:path";

const ROOT = join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"), "projects");
const REPLY_MAX = 2000;

// Claude Code names a project folder after its path with every other character a dash.
function find(session, cwd) {
  const file = `${session}.jsonl`;
  const guess = join(ROOT, cwd.replace(/[^A-Za-z0-9]/g, "-"), file);
  if (existsSync(guess)) return guess;
  for (const dir of readdirSync(ROOT)) if (existsSync(join(ROOT, dir, file))) return join(ROOT, dir, file);
  return null;
}

async function summarize(path) {
  let title = null;
  let prompt = null;
  let reply = null;
  for await (const line of createInterface({ input: createReadStream(path), crlfDelay: Infinity })) {
    const kind = line.includes('"type":"assistant"')
      ? "assistant"
      : line.includes('"type":"ai-title"')
        ? "title"
        : line.includes('"type":"last-prompt"')
          ? "prompt"
          : null;
    if (!kind) continue;
    let j;
    try {
      j = JSON.parse(line);
    } catch {
      continue;
    }
    if (j.type === "ai-title" && j.aiTitle) title = j.aiTitle;
    else if (j.type === "last-prompt" && j.lastPrompt) prompt = j.lastPrompt;
    else if (j.type === "assistant" && !j.isSidechain && Array.isArray(j.message?.content)) {
      const text = j.message.content
        .filter((c) => c.type === "text")
        .map((c) => c.text)
        .join("\n")
        .trim();
      if (text) reply = text;
    }
  }
  if (reply && reply.length > REPLY_MAX) reply = `${reply.slice(0, REPLY_MAX)}…`;
  return { title, prompt, reply };
}

const wanted = JSON.parse(process.argv[2] ?? "[]");
const out = {};
await Promise.all(
  wanted.map(async ({ session, cwd }) => {
    const path = existsSync(ROOT) ? find(session, cwd ?? "") : null;
    if (path) out[session] = await summarize(path).catch(() => null);
  }),
);
process.stdout.write(JSON.stringify(out));
