# My Files

The Herdr app's Files tab: a native tree of the tab's repo with the tab's own
nvim beside it, opened from the tree, cmd-e or cmd-o. The tree and nvim are
independent: the Files tab never opens nvim on its own, and closing nvim or
moving to another panel tab leaves everything as it was.

## Credit

My Files started as a copy of the Herdr app mods of
[herdr-nvim](https://github.com/ChmaraX/herdr-nvim) by ChmaraX (MIT License),
`herdr-nvim` and `herdr-nvim-header`. It still runs herdr-nvim's binary and Lua
plugin, built from a pinned commit by `run_after_install-herdr-nvim.sh`, which
manage each tab's nvim. The binary still sends three commands to a mod named
`herdr-nvim` (swap, reveal, toggle); `mods/herdr-nvim` relays them here.
