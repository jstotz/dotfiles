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
    // open -n starts a second Chrome process, which hands the link to the running Chrome in
    // that profile and exits.
    hs.task
        .create(
            "/usr/bin/open",
            ["-na", "Google Chrome", "--args", `--profile-directory=${profile}`, url],
            (exitCode, reason, error) => {
                if (exitCode !== 0) console.error(`[ChromeProfileRouter] opening ${url} failed: ${reason} ${error ?? ""}`)
            },
        )
        .start()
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
