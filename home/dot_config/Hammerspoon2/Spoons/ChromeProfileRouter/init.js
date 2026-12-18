/**
 * Makes Hammerspoon 2 the default web browser and opens each `http`/`https` link in the Google
 * Chrome profile its rules choose.
 *
 * Rules are checked in order and the first that matches picks the profile; a link no rule
 * matches opens in `defaultProfile`. A rule matches a link whose host is one of its `domains`
 * or a subdomain of one, or a GitHub link under one of its `githubOwners`
 * (`github.com/<owner>/...` or `github.com/orgs/<owner>/...`).
 *
 * Profiles are Chrome's folder names for them (the end of "Profile Path" on `chrome://version`),
 * such as `"Default"` or `"Profile 1"`, since that's what Chrome's `--profile-directory` takes.
 *
 * Links go straight to the running Chrome over its `SingletonSocket`, the way a second Chrome
 * process would hand them over, so no new process starts. Starting one can take seconds while
 * macOS re-checks Chrome's framework. When that handoff fails, as when Chrome isn't running, the
 * link is opened by starting Chrome with `open -na` instead.
 *
 * @example
 * hs.spoons.use("ChromeProfileRouter", {
 *     config: {
 *         rules: [
 *             { profile: "Default", domains: ["youtube.com"], githubOwners: ["me"] },
 *             { profile: "Profile 1", githubOwners: ["my-employer"] },
 *         ],
 *         defaultProfile: "Profile 1",
 *     },
 *     start: true,
 * })
 */

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
// How long to wait for Chrome to acknowledge a handoff before launching instead.
const HANDOFF_TIMEOUT_SECONDS = 2

let started = false

const spoon = module.exports = {
    /**
     * The rules, checked in order. Each names a `profile` and matches links on any of its
     * `domains` (subdomains included) or under any of its `githubOwners`.
     * @type {{profile: string, domains?: string[], githubOwners?: string[]}[]}
     */
    rules: [],

    /**
     * The profile for links no rule matches.
     * @type {string}
     */
    defaultProfile: "Default",

    profileFor, open, start, stop,
}

/**
 * The profile a link opens in.
 * @param {string} url The link
 * @returns {string} The profile's folder name
 */
function profileFor(url) {
    const parts = hs.http.urlParts(url)
    const link = { host: (parts?.host ?? "").toLowerCase(), path: parts?.path ?? "" }
    const rule = spoon.rules.find((r) => onDomain(link, r.domains) || underGitHubOwner(link, r.githubOwners))
    return rule ? rule.profile : spoon.defaultProfile
}

/**
 * Opens a link in Chrome, in the profile its rules choose.
 * @param {string} url The link
 * @returns {typeof spoon} The Spoon, so calls can be chained
 */
function open(url) {
    const profile = profileFor(url)
    handOff(url, profile, () => launch(url, profile))
    return spoon
}

/**
 * Starts receiving links, and asks macOS to make Hammerspoon 2 the default web browser if it
 * isn't already; macOS asks the user to confirm.
 * @returns {typeof spoon} The Spoon, so calls can be chained
 */
function start() {
    if (started) return spoon
    hs.urlevent.httpCallback = (scheme, host, params, fullURL) => open(fullURL)
    for (const scheme of ["http", "https"]) {
        if (hs.urlevent.getDefaultHandler(scheme) !== hs.appinfo.bundleIdentifier) {
            hs.urlevent.setDefaultHandler(scheme, hs.appinfo.bundleIdentifier)
        }
    }
    started = true
    console.log("[ChromeProfileRouter] started")
    return spoon
}

/**
 * Stops receiving links. Hammerspoon 2 stays the default web browser, so links do nothing
 * until it's started again or another browser is made the default.
 * @returns {typeof spoon} The Spoon, so calls can be chained
 */
function stop() {
    if (!started) return spoon
    hs.urlevent.httpCallback = null
    started = false
    console.log("[ChromeProfileRouter] stopped")
    return spoon
}

// The link's host is one of these domains or a subdomain of one.
function onDomain({ host }, domains = []) {
    return domains.some((d) => host === d || host.endsWith(`.${d}`))
}

// The link is github.com/<owner>/... or github.com/orgs/<owner>/... for one of these owners.
function underGitHubOwner({ host, path }, owners = []) {
    if (host !== "github.com" && host !== "www.github.com") return false
    const [first, second] = path.split("/").filter(Boolean).map((s) => s.toLowerCase())
    const wanted = owners.map((o) => o.toLowerCase())
    return wanted.includes(first) || (first === "orgs" && wanted.includes(second))
}

// Sends the link to the running Chrome over its SingletonSocket, in the message a second Chrome
// process sends (chrome/browser/process_singleton_posix.cc): "START", the current folder, then
// the command line, separated by NULs. Chrome replies "ACK" once it has taken the link, or
// "SHUTDOWN" if it's quitting. Anything but "ACK" calls fallback, once.
function handOff(url, profile, fallback) {
    const path = `${hs.fs.homeDirectory()}/Library/Application Support/Google/Chrome/SingletonSocket`
    const message = ["START", "/", CHROME, `--profile-directory=${profile}`, url].join("\0")
    let done = false
    const finish = (socket, handedOff, why) => {
        if (done) return
        done = true
        timer.stop()
        if (socket.isConnected) socket.disconnect()
        if (!handedOff) {
            console.log(`[ChromeProfileRouter] handoff failed (${why}), launching Chrome`)
            fallback()
        }
    }
    const socket = hs.socket.create()
    const timer = hs.timer.doAfter(HANDOFF_TIMEOUT_SECONDS, () => finish(socket, false, "no reply"))
    socket
        .setCallback((event, s, data) => {
            if (event === "connected") s.write(message).readAvailable()
            else if (event === "data") {
                const reply = hs.socket.decodeText(data, true)
                finish(s, reply === "ACK", `Chrome replied ${reply}`)
            } else if (event === "error") finish(s, false, data)
            else if (event === "disconnected") finish(s, false, "disconnected")
        })
        .connectUnix(path)
}

// Starts a second Chrome process with the profile, which hands the link to the running Chrome
// or, if none is running, starts Chrome.
function launch(url, profile) {
    hs.task
        .create(
            "/usr/bin/open",
            ["-na", "Google Chrome", "--args", `--profile-directory=${profile}`, url],
            (exitCode, reason, error) => {
                if (exitCode !== 0) console.error(`[ChromeProfileRouter] opening ${url} failed: ${reason} ${error ?? ""}`)
            },
        )
        .start()
}
