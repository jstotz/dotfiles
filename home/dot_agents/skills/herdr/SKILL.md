---
name: herdr
description: Control Herdr when the user asks to use it or manage work inside it — spaces or workspaces, tabs, panes, terminals, agents, layouts, or mods — in the Herdr desktop app (herdr-core). Also load it before running terminal-browser in Herdr (HC_TERMINAL_ID is set): its --split, ls and action fail there without a workaround.
---

# Herdr

Herdr is the desktop app, backed by herdr-core; `HC_TERMINAL_ID` is set in its
terminals. Load its guides from the installed binaries and follow them:

- Run `hc --skill` to start, read, message, and coordinate
  terminals and agents. Run `herdr-app --skill` as well when the request
  changes what the window shows (layouts, mods, keys, panels) or acts on
  spaces and tabs. The desktop app calls workspaces "spaces"; when the user
  says "workspace", they mean a space. Create spaces and tabs the user should
  see through `herdr-app` commands: a terminal started with `hc run` alone
  stays out of the window.
- The sidebar sorts spaces into named groups, with pinned spaces first; manage
  them with `herdr-space-group` (run it without arguments for usage). When the
  user names a group for a new space, put the space there using the ID that
  `space.new` returns.
- The Changes panel (the My Review mod) keeps GitHub-style Viewed marks per
  file; read and set them with `my-review-viewed` (run it without arguments for
  usage), for example when the user asks to mark files matching a pattern as
  viewed.
- The sidebar flags spaces ready to archive (worktrees whose PRs are merged, or
  approved by the user as a reviewer, with no busy agent); list them with
  `my-sidebar-ready`. Archiving is the user's call: `herdr-app do
  my-sidebar.archive-ready` opens the list to pick from.
- The sidebar's Tasks tab lists the user's GitHub work: PRs asking for their
  review, issues assigned to them, and PRs they reviewed. List it with
  `my-sidebar-tasks list`. When the user gives you a PR or issue link to start,
  or asks to start their reviews or issues, run `my-sidebar-tasks start
  <link>...`. It does exactly what the tab's Start button does (a Worktrunk
  worktree, a space in the Reviews or In Design group, Claude with the review or
  planning prompt) and waits for the space. Don't build these spaces by hand
  with `space.new`.
- A space works on the GitHub issues linked to its branch, plus those its PR
  closes; a space can have several, and the sidebar's Tasks tab and Issues panel
  show them. Manage them with `my-sidebar-issues` (`--help` for usage): `spaces`
  lists every space with its checkout, branch and issues, and `--space <ID or
  name> link|unlink <issue>...` changes one space's links. Name the space with
  `--space`, not the folder from `herdr-app ls`, which can differ from the
  checkout the sidebar reads. Links belong to the branch, so link only spaces on
  a branch of their own (a worktree), not a repository's main checkout. To link
  the user's existing issues to their spaces, compare `my-sidebar-issues spaces`
  with their issues (`gh issue list --assignee @me`, or `my-sidebar-tasks
  list`): an issue number in the branch name (`jstotz-758-...`) or the issue in
  the space's PR is a match; one that only looks related by title isn't. Link
  the clear matches, and ask the user about the rest.
- terminal-browser doesn't detect the desktop app yet
  (zenbu-labs/terminal-browser#291): it sees `TERM_PROGRAM=ghostty`, so
  `open --split`, `ls` and `action` fail with "could not find this pane in
  Ghostty". To show a page beside you, split your own pane by its pane ID
  (`p…`, not `$HC_TERMINAL_ID`) with the browser as the new pane's command:

  ```sh
  PANE=$(herdr-app ls | jq -r --arg t "$HC_TERMINAL_ID" '.. | objects | select(.terminal? == $t) | .pane')
  herdr-app do pane.split "{\"direction\":\"right\",\"pane\":\"$PANE\",\"argv\":[\"$HOME/.local/bin/terminal-browser\",\"open\",\"<absolute path or url>\"]}"
  ```

  Don't use `terminal.open --place right`: it splits the user's focused pane,
  maybe in another space, and the browser there failed to show graphics. To
  drive the browser, blank `TERM_PROGRAM` and name it: find its key with
  `TERM_PROGRAM= terminal-browser ls --all` (match the url you opened; stale
  browsers show "no pane"), then run `TERM_PROGRAM= terminal-browser action
  --browser <key> -- snapshot -i` (or eval, click, fill, open), and `action
  --browser <key> done` when finished. `herdr-app do pane.close` with the pane
  ID `pane.split` returned closes it. Drop this once #291 ships a Herdr host.

Load each guide once per session and reuse it. Read it again only if it is no
longer in context or Herdr has been upgraded. Reading this entrypoint
alone does not count as loading a guide.

Do not keep a copied command reference here. If the selected binary or its
`--skill` output is unavailable, report that rather than guessing commands.
