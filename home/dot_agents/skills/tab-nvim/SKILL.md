---
name: tab-nvim
description: Show files to the user in the Neovim split beside you in your Herdr tab, and drive that Neovim remotely. Use in Herdr (HC_TERMINAL_ID is set) whenever the user asks to open, show, or jump to files, lines, or diffs "in nvim / the editor / a split", and during code reviews when walking them through findings or changed code.
---

# Neovim beside you in Herdr

`tab-nvim` finds the Neovim in your own Herdr tab and controls it over its RPC
socket. Do not hunt for panes with `herdr-app ls`, start `nvim` yourself, or
send keystrokes with `hc keys`/`hc send`: `tab-nvim` already does the lookup,
and RPC works whatever mode the editor is in.

It picks, in order: the tab's herdr-nvim pane (the My Files / Cmd-E Neovim);
a plain `nvim` the user runs in another pane of the tab; otherwise it splits
the tab's herdr-nvim pane in beside you. It acts on your tab even when the
user is looking at a different one, and leaves keyboard focus where it is
unless you pass `--focus`.

```sh
tab-nvim where                          # JSON: kind (herdr-nvim|nvim|none), pane, socket, current file
tab-nvim open src/a.ts:42 [b.ts:7:3]    # open (splitting one in if needed); the last file stays shown
tab-nvim open --focus src/a.ts:42       # ...and hand the user the keyboard
tab-nvim qf --title "Review" <<'EOF'    # findings -> quickfix list, jumps to the first
src/a.ts:42: missing null check
src/b.ts:7:3: off-by-one in loop bound
EOF
tab-nvim diff [src/a.ts]                # the PR's diff against its target branch (or one file's)
tab-nvim toggle                         # diff <-> the file under its cursor, at that line
tab-nvim cmd 'cnext'                    # any Ex command; prints its output
tab-nvim lua 'return vim.api.nvim_buf_get_name(0)'           # any Lua chunk; prints the return value as JSON
tab-nvim focus                           # give the Neovim pane the keyboard
```

Paths are resolved against your working directory. `cmd`, `lua` and `focus`
need a Neovim already in the tab: run `open`, `qf` or `diff` first. The
quickfix list survives later `open`s; `:copen` shows it again.

## Code reviews

- To walk the user through findings, load them all with `qf` (one
  `path:line: summary` per finding) instead of opening files one by one. The
  user moves through them with `:cnext`/`:cprev`; you can too, with
  `tab-nvim cmd cnext`.
- To show one spot while you talk about it, `open path:line`.
- "Show me the diff" means `tab-nvim diff`: the checked-out branch against
  its PR's target branch (asked of `gh`, fetched first, so stacked PRs and a
  stale local `main` don't skew it), from the merge base to the working tree.
  Without a PR it uses origin's default branch; `--base <ref>` overrides.
  The whole branch opens in CodeDiff through review.nvim (in its own Neovim
  tab, reused on the next call), so the user's review comments work there;
  `diff <path>` opens just that file's diff.
- "Toggle", "back to the file", "show the diff again" mean `tab-nvim toggle`:
  from the diff it opens the working file under the diff's cursor, at that
  line, in the normal editing tab; from there it returns to the diff. The user
  can do the same themselves with CodeDiff's `gf` and Neovim's `g<Tab>`.
- Check what the user is looking at, or whether a buffer has unsaved edits,
  with `where` before replacing their view. Never write or close buffers the
  user has modified unless asked.

If `tab-nvim` fails outside a Herdr terminal or on a remote space, say so
rather than falling back to keystrokes.
