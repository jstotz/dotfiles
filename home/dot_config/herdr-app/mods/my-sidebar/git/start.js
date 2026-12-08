// Start from outside the sidebar: ~/.local/bin/my-sidebar-tasks `start <link>` sends
// `herdr-app do my-sidebar.start-task:<request id>:<link>`; panel-toggle.js files it
// under START_REQUESTS_KEY; the sidebar (publishTasks) resolves the link to a task
// (git/tasks.js: any PR or issue, not only those in the Tasks tab) and queues its
// space exactly as Start does (requestSpaces). Each request's progress goes to
// <app home>/data/my-sidebar/start-results.json, which the command reads:
//   resolving  asking GitHub what the link is
//   queued, starting
//   made       the space is up: `space` and `name`
//   exists     it had a space already: `space` and `name`
//   failed     `error` says why (no checkout of its repository, GitHub, wt…)
// `start --instructions` sends `start-task:<id>+<instructions, URI-encoded>:<link>`; they go
// with the space's job like Start with instructions… (git/work-spaces.js).
import { exec, shared, setShared, spaces, appHome, readTextFile, writeTextFile, checking } from "herdr";
import { parseTaskRef, taskQuery, readTask } from "./tasks.js";
import { checkoutFor } from "./reviews.js";
import { spaceJobs, requestSpaces, jobErrors } from "./work-spaces.js";
import { github } from "./github.js";

export const START_REQUESTS_KEY = "my-sidebar.start-requests";
const RESULTS_KEY = "my-sidebar.start-results";
// Requests and results older than this are dropped.
const KEEP_MS = 60 * 60000;
const DONE = new Set(["made", "exists", "failed"]);

/** panel-toggle.js: a `start-task:<id>:<link>` command. */
export function fileStartRequest(command) {
  const rest = command.slice("start-task:".length);
  const at = rest.indexOf(":");
  if (at <= 0) return;
  const [id, encoded] = rest.slice(0, at).split("+");
  const instructions = encoded ? decodeInstructions(encoded) : "";
  const fresh = Object.entries(shared(START_REQUESTS_KEY) ?? {}).filter(([, r]) => Date.now() - r.at < KEEP_MS);
  setShared(START_REQUESTS_KEY, {
    ...Object.fromEntries(fresh),
    [id]: { link: rest.slice(at + 1), at: Date.now(), ...(instructions ? { instructions } : {}) },
  });
}

function decodeInstructions(encoded) {
  try {
    return decodeURIComponent(encoded);
  } catch {
    return "";
  }
}

const results = () => shared(RESULTS_KEY) ?? {};
const nameOf = (id) => spaces().find((s) => s.id === id)?.name ?? "";

function settle(id, result) {
  const kept = Object.entries(results()).filter(([, r]) => Date.now() - r.at < KEEP_MS);
  setShared(RESULTS_KEY, { ...Object.fromEntries(kept), [id]: { ...result, at: Date.now() } });
}

let written = "";
let writes = null;
function write() {
  const text = `${JSON.stringify(results(), null, 2)}\n`;
  if (text === written || checking()) return;
  written = text;
  const folder = `${appHome()}/data/my-sidebar`;
  const file = `${folder}/start-results.json`;
  writes = (writes ?? exec("mkdir", ["-p", folder]))
    .then(async () => writeTextFile(file, text, await readTextFile(file)))
    .catch((e) => console.warn(`my-sidebar start-results.json: ${e.message ?? e}`));
}

/**
 * The sidebar calls this from publishTasks, once every space's PRs and issues are
 * known: `spaceOf` (task id -> space), `checkouts`, and the tasks it has listed.
 */
export function runStartRequests({ spaceOf, checkouts, listed }, cx) {
  const done = results();
  for (const [id, request] of Object.entries(shared(START_REQUESTS_KEY) ?? {})) {
    if (done[id] || Date.now() - request.at > KEEP_MS) continue;
    const ref = parseTaskRef(request.link);
    if (!ref) {
      settle(id, { state: "failed", link: request.link, error: "Not a GitHub PR or issue link (or owner/repo#N)." });
      continue;
    }
    settle(id, { state: "resolving", link: request.link });
    cx.spawn(async () => {
      try {
        const want = `${ref.repository}#${ref.number}`.toLowerCase();
        let task = listed.find((t) => t.id === want);
        if (!task) {
          // Asked at once rather than batched: someone is waiting on it.
          task = readTask(await github.graphql(taskQuery(ref)), ref);
        }
        const base = { link: request.link, task: task.id, kind: task.kind, title: task.title };
        const space = spaceOf.get(task.id);
        if (space) return settle(id, { ...base, state: "exists", space, name: nameOf(space) });
        if (spaceJobs()[task.id]) return settle(id, { ...base, state: "queued" });
        const checkout = checkoutFor(task.repository, checkouts);
        if (!checkout)
          return settle(id, {
            ...base,
            state: "failed",
            error: `No open space has ${task.repository} checked out to make the worktree from.`,
          });
        jobErrors.delete(task.id);
        requestSpaces([{ ...task, checkout }], request.instructions);
        settle(id, { ...base, state: "queued" });
      } catch (e) {
        settle(id, { state: "failed", link: request.link, error: String(e.message ?? e) });
      }
    });
  }

  // Follow the queued ones to their space.
  const jobs = spaceJobs();
  for (const [id, r] of Object.entries(results())) {
    if (DONE.has(r.state) || !r.task) continue;
    const space = spaceOf.get(r.task);
    const job = jobs[r.task];
    if (space) settle(id, { ...r, state: "made", space, name: nameOf(space) });
    else if (job?.state === "running" && r.state !== "starting") settle(id, { ...r, state: "starting" });
    else if (!job && jobErrors.has(r.task)) settle(id, { ...r, state: "failed", error: jobErrors.get(r.task) });
    // Made, but its space wasn't seen before the job settled: say so without an id.
    else if (!job && r.state !== "resolving") settle(id, { ...r, state: "made", space: null, name: "" });
  }
  write();
}
