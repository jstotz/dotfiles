// Reading and changing the issues linked to a checkout's branch: branch.<b>.herdr-issue,
// one "owner/repo#N" per value (git/issues.js). ~/.local/bin/my-sidebar-issues does
// the same for agents and scripts.
import { exec, setShared } from "herdr";
import { ISSUE_LINK_CONFIG, ISSUE_LINKS_KEY } from "./issues.js";
import { githubRepository } from "./pr-status.js";

const git = (cwd, on, args) => exec("git", args, { cwd, on });

async function branchOf(cwd, on) {
  const head = await git(cwd, on, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
  if (head.code !== 0) throw new Error("This checkout isn't on a branch.");
  return head.stdout.trim();
}

/** The checkout's branch and its linked issues. */
export async function linkedIssues(cwd, on) {
  const branch = await branchOf(cwd, on);
  const r = await git(cwd, on, ["config", "--get-all", `branch.${branch}.${ISSUE_LINK_CONFIG}`]);
  if (r.code !== 0 && r.code !== 1) throw new Error("Couldn't read the linked issues.");
  return { branch, issues: (r.stdout ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean) };
}

/** Links (or unlinks) "owner/repo#N" to the checkout's branch, and tells the sidebar. */
export async function linkIssue(cwd, on, ref, linked) {
  const { branch, issues } = await linkedIssues(cwd, on);
  const key = `branch.${branch}.${ISSUE_LINK_CONFIG}`;
  const same = issues.filter((i) => i.toLowerCase() === ref.toLowerCase());
  if (linked && !same.length) await git(cwd, on, ["config", "--add", key, ref]);
  if (!linked) for (const value of same) await git(cwd, on, ["config", "--unset-all", "--fixed-value", key, value]);
  setShared(ISSUE_LINKS_KEY, Date.now());
}

/** The checkout's GitHub repository, for a bare issue number: origin's, else the first. */
export async function checkoutRepository(cwd, on) {
  const r = await git(cwd, on, ["config", "--get-regexp", "^remote\\..*\\.url$"]);
  const remotes = (r.stdout ?? "")
    .split(/\r?\n/)
    .map((line) => [line.split(/\s+/)[0], githubRepository(line.replace(/^\S+\s+/, "") || "")])
    .filter(([, repository]) => repository);
  return (remotes.find(([name]) => name === "remote.origin.url") ?? remotes[0])?.[1] ?? null;
}
