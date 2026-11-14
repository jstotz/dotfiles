#!/bin/sh
# Builds herdr-nvim's binary from a pinned, reviewed commit and installs its
# runtime (the binary and its Lua plugin) for the Herdr app. The app side is the
# My Files mods in dotfiles (mods/my-files, mods/my-files-header, and the
# mods/herdr-nvim relay), which run the runtime through
# ~/.local/share/herdr-nvim/bin/herdr-nvim. herdr-nvim's own installer and its
# mods aren't used.
#
# Runs on every apply but returns at once when this commit is installed. Review
# the new source before changing the commit.
set -eu

commit=11ae164804b3094c0846f2c6d52a9ac5344fe623
share=${XDG_DATA_HOME:-$HOME/.local/share}/herdr-nvim
marker=$share/installed-commit
root=$share/app/$(printf %s "$commit" | cut -c1-12)
wrapper=$share/bin/herdr-nvim

[ "$(cat "$marker" 2>/dev/null)" = "$commit" ] && [ -x "$wrapper" ] && exit 0
command -v herdr-app >/dev/null 2>&1 || exit 0
for dependency in git mise; do
    if ! command -v "$dependency" >/dev/null 2>&1; then
        printf 'herdr-nvim: missing %s. Install the Brewfile, then rerun chezmoi apply.\n' "$dependency" >&2
        exit 0
    fi
done

src=$(mktemp -d)
trap 'rm -rf "$src"' EXIT
git clone --quiet https://github.com/ChmaraX/herdr-nvim "$src"
git -C "$src" checkout --quiet "$commit"
# Built here rather than downloaded, so what runs is the reviewed source.
mise exec --cd "$HOME" -- cargo build --release --locked --quiet --manifest-path "$src/Cargo.toml"

# The runtime, as herdr-nvim's installer lays it out: running nvims keep theirs.
staged=$(mktemp -d "$share/.new.XXXXXX" 2>/dev/null || { mkdir -p "$share" && mktemp -d "$share/.new.XXXXXX"; })
mkdir -p "$staged/bin"
cp "$src/target/release/herdr-nvim" "$src/herdr-app/install-nvim.sh" "$staged/bin/"
cp -R "$src/lua" "$src/plugin" "$staged/"
echo "$commit" >"$staged/runtime-stamp"
mkdir -p "$share/app"
rm -rf "$root"
mv "$staged" "$root"

mkdir -p "$(dirname "$wrapper")"
cat >"$wrapper.new" <<WRAPPER
#!/bin/sh
# Written by run_after_install-herdr-nvim.sh (dotfiles).
export HERDR_NVIM_HOST=app
export HERDR_NVIM_SELF='$wrapper'
export HERDR_NVIM_PLUGIN_ROOT='$root'
export HERDR_APP_BIN='$(command -v herdr-app)'
export HERDR_APP_HOME='${HERDR_APP_HOME:-$HOME/.config/herdr-app}'
exec '$root/bin/herdr-nvim' "\$@"
WRAPPER
chmod +x "$wrapper.new"
mv "$wrapper.new" "$wrapper"
echo "$commit" >"$marker"
