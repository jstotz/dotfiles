// Hammerspoon 2 configuration. Reload from the menu bar icon, or hs.reload().

// Lets the hs2 command-line tool talk to this config.
hs.ipc.start();

// Hammerspoon 2 is the default browser: it opens each link in the Chrome profile it belongs to.
const { profileFor } = require('./link-routing.js');

hs.urlevent.httpCallback = (scheme, host, params, fullURL) => {
  const profile = profileFor(hs.http.urlParts(fullURL));
  // open -n starts a second Chrome process, which hands the link to the running Chrome in
  // that profile and exits.
  hs.task
    .create(
      '/usr/bin/open',
      ['-na', 'Google Chrome', '--args', `--profile-directory=${profile}`, fullURL],
      (exitCode, reason, error) => {
        if (exitCode !== 0) console.error(`link-routing: opening ${fullURL} failed: ${reason} ${error ?? ''}`);
      },
    )
    .start();
};

// Ask macOS to make Hammerspoon 2 the default browser, unless it already is.
// macOS asks for confirmation the first time.
for (const scheme of ['http', 'https']) {
  if (hs.urlevent.getDefaultHandler(scheme) !== hs.appinfo.bundleIdentifier) {
    hs.urlevent.setDefaultHandler(scheme, hs.appinfo.bundleIdentifier);
  }
}
