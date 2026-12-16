// Hammerspoon 2 configuration. Reload from the menu bar icon, or hs.reload().
// My own Spoons live in Spoons/; see the hammerspoon2 agent skill for how they're written.

// Lets the hs2 command-line tool talk to this config.
hs.ipc.start();

// Chrome profiles by folder name (chrome://version, "Profile Path").
const PERSONAL = 'Default';
const RELEASE = 'Profile 1';
const AXLEAUTO = 'Profile 3';

// Hammerspoon 2 is the default browser and opens each link in the right Chrome profile.
// This is a work laptop, so anything no rule claims opens in AxleAuto: other GitHub links,
// axleauto.ai, axleauto.sentry.io, claude.ai, inngest.com, vercel.com and the rest.
hs.spoons.use('ChromeProfileRouter', {
  config: {
    rules: [
      { profile: PERSONAL, domains: ['youtube.com', 'youtu.be', 'fastmail.com'], githubOwners: ['jstotz'] },
      { profile: RELEASE, githubOwners: ['releasehub-com', 'awesome-release', 'releasehub-samples'] },
    ],
    defaultProfile: AXLEAUTO,
  },
  start: true,
});
