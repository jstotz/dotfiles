I've been asked to review pull request {{repository}}#{{number}}, "{{title}}" by {{author}}: {{url}}

This worktree has the PR's branch ({{branch}}) checked out. Read the PR's description and its full diff against the base branch (`gh pr view {{number}}` and `gh pr diff {{number}}`), and read the surrounding code wherever you need it to understand a change.

Then publish an artifact for me that covers:

- What the PR does and why, in a few sentences.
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
