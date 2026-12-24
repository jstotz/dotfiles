#!/bin/sh
# Installs herdr-automations (DnzzL/herdr-automations) for the Herdr app: saved
# agent prompts on cron schedules, each run started by herdr-core as a space in
# the app. Its panel is My Sidebar's Automations tab (a copy of the upstream mod
# in mods/my-sidebar/views/automations-panel.js: keep the two at one version).
# From a pinned, reviewed release: the macOS binary, checked against the SHA-256s
# below.
#
# The binary goes in ~/.local/share/herdr-automations/bin, linked from
# ~/.local/bin, where the sidebar looks. `service install` writes
# ~/Library/LaunchAgents/dev.dnzzl.herdr-automations.plist, holding this shell's
# PATH so the scheduler finds hc, git and claude, and (re)starts it. Automations
# live in ~/.config/herdr/plugins/config/dnzzl.automations/automations.yaml,
# seeded by chezmoi and then owned by the panel; run history is under
# ~/.local/state/herdr/plugins/dnzzl.automations.
#
# Runs on every apply but returns at once when this version is installed. Review
# the new source, take the SHA-256s from the release's checksums.txt, and update
# the panel copy before changing the version.
set -eu

version=0.15.0
sha256_darwin_arm64=d7b27d33276daca0fa0932f25d9212376e5c2d6a5b63cc5ad359ffea9b304da5
sha256_darwin_amd64=b90ce5413c752e94f5a2ed081b3f3ead6eacb331ca7e4dd7760c65e51bdadc21

data=${XDG_DATA_HOME:-$HOME/.local/share}/herdr-automations
bin=$data/bin/herdr-automations
marker=$data/installed-version

[ "$(uname -s)" = Darwin ] || exit 0
[ "$(cat "$marker" 2>/dev/null)" = "$version" ] && [ -x "$bin" ] && exit 0
command -v herdr-app >/dev/null 2>&1 || exit 0

case "$(uname -m)" in
arm64) asset=herdr-automations_darwin_arm64 sha256=$sha256_darwin_arm64 ;;
x86_64) asset=herdr-automations_darwin_amd64 sha256=$sha256_darwin_amd64 ;;
*) printf 'herdr-automations: no release for %s.\n' "$(uname -m)" >&2; exit 0 ;;
esac

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

curl -fsSL "https://github.com/DnzzL/herdr-automations/releases/download/v$version/$asset" -o "$tmp/$asset"
if [ "$(shasum -a 256 "$tmp/$asset" | cut -d' ' -f1)" != "$sha256" ]; then
    printf 'herdr-automations: checksum mismatch for %s v%s, not installing.\n' "$asset" "$version" >&2
    exit 1
fi
chmod +x "$tmp/$asset"
mkdir -p "$data/bin" "$HOME/.local/bin"
mv "$tmp/$asset" "$bin"
ln -sfn "$bin" "$HOME/.local/bin/herdr-automations"

# Rewrites the plist and restarts the scheduler, so it runs the new binary.
"$bin" service install
echo "$version" >"$marker"
