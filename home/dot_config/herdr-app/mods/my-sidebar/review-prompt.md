I've been asked to review pull request {{repository}}#{{number}}, "{{title}}" by {{author}}: {{url}}

This worktree has the PR's branch ({{branch}}) checked out. Read the PR's description and its full diff against the base branch (`gh pr view {{number}}` and `gh pr diff {{number}}`), and read the surrounding code wherever you need it to understand a change.

Then publish an artifact for me that covers:

- What the PR does and why, in a few sentences.
- Design overview, placed before the findings and kept separate from them: the new concepts the PR introduces, so I understand the design before judging it. Cover new domain concepts (new entities, states, roles, rules or vocabulary the code now has) and new major technical concepts (a new service, abstraction, background job, queue, cache, integration, library or pattern). For each, say what it is, what it's responsible for, how it relates to the existing concepts, and where it lives in the code. If the PR introduces none, say so in one line.
- Data model changes, if the PR has any (migrations, schema files, model or entity definitions, persisted document shapes), right after the design overview:
  - An entity relationship diagram of the new and changed tables and the existing tables they relate to, with the new and changed parts set apart from the existing ones.
  - For each new table: its columns with types, nullability and defaults, its primary key, foreign keys (to what, and on-delete behaviour), indexes and unique constraints.
  - For each changed table: only what changed, as a list of added, removed or altered columns (with types, nullability and defaults), new or dropped foreign keys, indexes and constraints.
  - Anything about the migration itself worth checking: backfills, data transformations, locking or long-running steps on large tables, irreversible steps, and whether the code deploys safely before and after the migration runs.

  Link each to its spot in the diff. Problems you see in the data model still go in Findings, linked back to this section. If there are no data model changes, say so in one line.
- Event changes, if the PR has any (domain events, messages published to a queue or topic, webhooks, analytics or tracking events), right after the data model changes. List each with exact details:
  - New events: the event's name and where it's published from, its exact payload schema (every field with its type, whether it's required or nullable, and nested shapes spelled out), when it fires, and who consumes it.
  - Changed events: only what changed in the payload, as a list of fields added, removed, renamed or retyped, and changes to when it fires or where it goes.
  - Renamed or removed events: the old and new names, and the publishers and consumers that still use the old one.
  - Compatibility: whether existing consumers and stored or in-flight events still work, including consumers outside this repo, and any schema versioning involved.

  Link each to its spot in the diff. Problems you see still go in Findings, linked back to this section. If there are no event changes, say so in one line.
- Agent prompt and tooling changes, if the PR has any (system prompts, prompt templates, tool definitions and descriptions, skills, model or parameter settings, anything that changes what an LLM agent is told or can do), right after the event changes, so I can see how the agent's behaviour changes:
  - Prompt changes: show realistic before-and-after diffs of the text an agent would actually receive, not only the template source. Prefer real rendered prompts, from snapshot tests, test fixtures or recorded expectations, over reconstructing them yourself, and say which you did. Point out the new or changed instructions and the situations they show up in: if they're conditional, under exactly what conditions (feature flags, user or account settings, which agent or mode, what inputs), with an example of each case.
  - Tool changes: for each new, changed or removed tool, its name, its description and input schema as the model sees them, what it does, which agents get it, and whether it's on by default or behind a flag or setting.
  - Behaviour: in a few sentences, how you'd expect the agent to act differently, and in which situations.
  - Evals: whether evals or tests cover the changes, which ones (linked), and what they check. If none do, say so plainly.

  Link each to its spot in the diff. Problems you see still go in Findings, linked back to this section. If there are no agent prompt or tooling changes, say so in one line.
- The major design decisions and architectural choices it makes, the alternatives it passed over, and how it fits with the existing code.
- Findings: the areas I should look into in more detail, such as risky or subtle changes, missing tests, edge cases, and behaviour changes that aren't obvious from the diff. Look especially for changes that go beyond the PR's stated goal, or the goal of the issue it references: a refactoring done along the way, a widely used service or shared helper touched as a side effect, a change in behaviour for callers the PR isn't about. These aren't necessarily problems, but they're easy to miss because they don't look core to the PR, so flag them and say who else they affect. Give each finding its own numbered section with an anchor, link it to the change on GitHub, and leave a "Decision: undecided" line in it.
- Open questions: an empty section, with a line saying there are none yet, for things I've flagged but haven't decided on.
- Draft comments: an empty section, with a line saying none are drafted yet, where the comments I decide to leave will go.

Whenever the artifact links to a change in the PR (findings, draft comments, anywhere else), link to that spot in the diff on the PR's "Files changed" tab, so I see the change itself, not just the finished code at that line. Link to code outside the diff only when you mean the surrounding code rather than the change.

I'll then walk through the artifact with you and ask questions. As we go, keep it up to date:

- When I decide about a finding, update its Decision line: either that I won't comment on it (with my reason in a few words if I gave one), or that I will, with a link to its draft comment.
- Each draft comment gets its own anchored entry in the Draft comments section: the file and line it attaches to (or that it's a general review comment), the comment text exactly as it would be posted, and a link back to the finding it came from. I should be able to jump back and forth between findings and draft comments.
- When I raise something you didn't flag, add it to the Findings section as a new numbered finding marked as raised by me, with the same details as yours, and link it to its draft comment.
- When I flag something I haven't decided on yet (a doubt, something to check, a question for the author), add it to Open questions with enough context to pick it up later, linked to its finding if it has one. When it's settled, remove it from the list and record the outcome on its finding or draft comment.
- When I change or drop a draft comment, update both its entry and its finding.

Don't approve, comment on, or otherwise change the PR on GitHub, and don't push anything, until I explicitly tell you to post the comments. When I do, first check Open questions: if anything is still on it, walk me through each one until it's settled, and don't post while any remain. Then every draft comment from the artifact should end up in a single pending review of mine on GitHub, as unpublished draft comments on their lines, with any general comment as the review's summary. Leave the review pending; I'll submit it myself. If I already have a pending review on the PR, tell me before touching it. After posting, mark each draft comment in the artifact as posted.
