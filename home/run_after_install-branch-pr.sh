#!/bin/sh
# Installs the Branch PR mod (munza/herdr-mods, branch-pr) for the Herdr app from
# a pinned, reviewed commit with its own installer, which builds its Go helper and
# copies only mods/branch-pr into the app home. The tracked my-main layout,
# my-tabs and keys.json already place it (the PRs panel tab, cmd-g).
#
# Runs on every apply but returns at once when this commit is installed. Review
# the new source before changing the commit.
set -eu

commit=860626068cb7e32a1db96b2f66baadc271d5667a
app_home=${HERDR_APP_HOME:-$HOME/.config/herdr-app}
marker=${XDG_DATA_HOME:-$HOME/.local/share}/herdr-branch-pr/installed-commit

[ "$(cat "$marker" 2>/dev/null)" = "$commit" ] && exit 0
command -v herdr-app >/dev/null 2>&1 || exit 0
[ -d "$app_home" ] || exit 0
for dependency in git mise; do
    if ! command -v "$dependency" >/dev/null 2>&1; then
        printf 'branch-pr: missing %s. Install the Brewfile, then rerun chezmoi apply.\n' "$dependency" >&2
        exit 0
    fi
done

src=$(mktemp -d)
trap 'rm -rf "$src"' EXIT
git clone --quiet --filter=blob:none --no-checkout https://github.com/munza/herdr-mods "$src"
git -C "$src" checkout --quiet "$commit" -- branch-pr
# The installer refuses to replace an install unless told it's an update.
update=
[ -f "$app_home/mods/branch-pr/mod.json" ] && update=--update
mise exec --cd "$HOME" -- go -C "$src/branch-pr/helper" run ./install $update
mkdir -p "$(dirname "$marker")"
echo "$commit" >"$marker"
