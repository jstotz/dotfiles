#!/bin/sh
# Installs Revive (dmazlum/herdr-revive) for the Herdr app from a pinned, reviewed
# commit: after a reboot it resumes the Claude Code, Codex, Cursor, pi and omp
# sessions Herdr's terminals lost. It copies mods/revive into the app home, then
# runs Revive's own installer with --no-shell, which adds its SessionStart and
# SessionEnd hooks to ~/.claude/settings.json, ~/.codex/hooks.json and
# ~/.cursor/hooks.json, links its pi and omp extensions, and leaves a
# .revive-backup beside each file it changes. Its shell block lives in dot_zshrc
# instead, since chezmoi owns ~/.zshrc. Codex records only with its shared daemon
# off (daemon_auto_start = false in ~/.codex/config.toml).
#
# Runs on every apply but returns at once when this commit is installed. Review
# the new source before changing the commit.
set -eu

commit=6e1b4a274351ec4bfb4b989587d69419f375e48a
app_home=${HERDR_APP_HOME:-$HOME/.config/herdr-app}
mod=$app_home/mods/revive
marker=${XDG_DATA_HOME:-$HOME/.local/share}/herdr-revive/installed-commit

[ "$(cat "$marker" 2>/dev/null)" = "$commit" ] && [ -f "$mod/revive.mjs" ] && exit 0
command -v herdr-app >/dev/null 2>&1 || exit 0
[ -d "$app_home" ] || exit 0
for dependency in git mise; do
    if ! command -v "$dependency" >/dev/null 2>&1; then
        printf 'herdr-revive: missing %s. Install the Brewfile, then rerun chezmoi apply.\n' "$dependency" >&2
        exit 0
    fi
done

src=$(mktemp -d)
trap 'rm -rf "$src"' EXIT
git clone --quiet --filter=blob:none --no-checkout https://github.com/dmazlum/herdr-revive "$src"
git -C "$src" checkout --quiet "$commit" -- mods/revive

# Swapped in whole: Herdr reloads the mod when its folder changes.
mkdir -p "$app_home/mods"
rm -rf "$mod.new"
cp -R "$src/mods/revive" "$mod.new"
rm -rf "$mod"
mv "$mod.new" "$mod"

mise exec --cd "$HOME" -- node "$mod/revive.mjs" install --no-shell
mkdir -p "$(dirname "$marker")"
echo "$commit" >"$marker"
