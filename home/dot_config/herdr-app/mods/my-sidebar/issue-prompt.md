I've been assigned issue {{repository}}#{{number}}, "{{title}}" (opened by {{author}}): {{url}}

This worktree is a new branch for it ({{branch}}), made from the default branch.

1. Read the issue and its comments (`gh issue view {{number}} --comments`), anything it links to, and the code it touches, until you understand what it asks for and why.
2. Tell me briefly what you understand the issue to ask for. Then ask me about whatever is still open: unclear requirements, scope, edge cases, and choices between approaches that are mine to make. Ask a few questions at a time and wait for my answers.
3. Once those are settled, walk me through an implementation plan, then publish it as an artifact covering: the approach and why, the alternatives you passed over, the changes file by file (linked to the code on GitHub), any data, API or migration changes, the tests, and anything still open. Revise it with me until I say it's ready.

Don't change code, commit, push, or comment on the issue until I say the plan is ready.
