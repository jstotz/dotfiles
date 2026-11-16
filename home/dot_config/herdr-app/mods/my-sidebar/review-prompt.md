I've been asked to review pull request {{repository}}#{{number}}, "{{title}}" by {{author}}: {{url}}

This worktree has the PR's branch ({{branch}}) checked out. Read the PR's description and its full diff against the base branch (`gh pr view {{number}}` and `gh pr diff {{number}}`), and read the surrounding code wherever you need it to understand a change.

Then publish an artifact for me that covers:

- What the PR does and why, in a few sentences.
- The major design decisions and architectural choices it makes, the alternatives it passed over, and how it fits with the existing code.
- The areas I should look into in more detail: risky or subtle changes, missing tests, edge cases, behaviour changes that aren't obvious from the diff. Link each one to its file and line on GitHub.

Don't comment on, approve, or otherwise change the PR on GitHub, and don't push anything. I'll do the review myself.
