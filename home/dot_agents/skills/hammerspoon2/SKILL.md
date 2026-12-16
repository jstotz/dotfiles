---
name: hammerspoon2
description: Write, change or debug Jay's Hammerspoon 2 config and private Spoons (~/.config/Hammerspoon2, kept in the dotfiles at home/dot_config/Hammerspoon2). Use for any Hammerspoon 2 automation: link routing to Chrome profiles, hotkeys, windows, timers, or a new Spoon. Not for Hammerspoon 1 (Lua, ~/.hammerspoon).
---

# Hammerspoon 2 config and private Spoons

Hammerspoon 2 runs JavaScript in JavaScriptCore. It is not Hammerspoon 1: the API differs, and
names that look plausible often don't exist.

## Layout

- The source is in the dotfiles at `home/dot_config/Hammerspoon2/`. Edit it there, never in
  `~/.config/Hammerspoon2/` directly, then run `chezmoi apply ~/.config/Hammerspoon2`.
- `init.js` stays small: it turns on `hs.ipc` and loads and configures Spoons with
  `hs.spoons.use("Name", { config, start: true })`. Personal data (rules, profiles, hotkeys)
  goes in that `config`, not in the Spoon.
- Each private Spoon is `Spoons/<Name>/` with `spoon.json` and `init.js`. The folder has no
  `.spoon2` suffix: that's the distributable form, and `hs.spoons.load()` doesn't find a folder
  named that way.
- Unit tests are in the dotfiles' `tests/`, run with `bun test`. They `require()` the Spoon's
  `init.js` after stubbing the `hs.*` calls it makes (see `tests/chrome-profile-router.test.ts`).
- `bundle.js` and `package.json` in the config folder came from Hammerspoon 2's setup, for
  bundling npm packages into `lib/`. They aren't in the dotfiles.

## Spoon conventions

Follow the official Spoons skill, vendored in
[references/upstream-spoons-skill.md](references/upstream-spoons-skill.md), and the Spoons guide
it points to, with these exceptions, since this repo has none of the template's tooling:

- **Apply:** reading the guides first, checking every API against the type declarations, items
  1–4 of "What this repository adds" (overview comment with `@example`, one `module.exports`
  literal, a `/** */` comment on every export), and the "Making changes" rules on settings
  (read from the exported object each time), no side effects at the top level, and hotkeys
  through `bindings`.
- **Ignore:** `init.d.ts` and TypeScript builds (item 5–6), README generation, the Commands
  table, "The tooling", `.github`, and version bumps (private Spoons are never updated with
  `hs.spoons.update()`). Also ignore its claim that you can't run Hammerspoon 2: you can, below.

## Check the API, don't guess it

- The type declarations of the installed version, which match what's running:
  `/Applications/Hammerspoon 2.app/Contents/Resources/hammerspoon.d.ts`. Grep it for every
  `hs.*` name you use.
- Docs: https://www.hammerspoon.org/2/main/js/ (getting started, Spoons guide, API reference).
- Known gaps: there is no `URL` or `URLSearchParams`; parse links with `hs.http.urlParts(url)`.

## Test in the running app

`hs.ipc.start()` in `init.js` lets the `hs2` CLI evaluate JavaScript in the live config:

```sh
chezmoi apply ~/.config/Hammerspoon2
printf '%s\n' 'hs.reload()' | hs2 --no-prompt
sleep 3
printf '%s\n' 'hs.spoons.ChromeProfileRouter.profileFor("https://github.com/jstotz")' | hs2 --no-prompt
```

Each line piped to `hs2` is evaluated and its value printed. After a reload, check that a Spoon
loaded with `hs.spoons.<Name>` and `hs.spoons.installed()`: a Spoon that fails to load leaves
whatever it handled (such as every link, for ChromeProfileRouter) broken until it's fixed.

## Updating the vendored skill

`references/upstream-spoons-skill.md` is `.agents/skills/hammerspoon2-spoons/SKILL.md` from
https://github.com/Hammerspoon/Spoons2Template (MIT) at commit
`e6c7dbe1685fbf94a374ed90df4360d0e69fe1af`. To update it, fetch the file again and record the
new commit here.
