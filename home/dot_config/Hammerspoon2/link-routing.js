// Which Chrome profile a link opens in. Rules run top to bottom and the first match wins;
// this is a work laptop, so anything no rule claims opens in AxleAuto.
//
// Profiles are Chrome's folder names (chrome://version, "Profile Path"), because that is
// what --profile-directory takes.

const PERSONAL = 'Default';
const RELEASE = 'Profile 1';
const AXLEAUTO = 'Profile 3';

// Hammerspoon 2's JavaScriptCore has no URL class, so split links by hand.
function parse(href) {
  const m = /^[a-z][a-z0-9+.-]*:\/\/([^/?#]*)([^?#]*)/i.exec(href);
  if (!m) return { host: '', path: '' };
  const host = m[1].replace(/^[^@]*@/, '').replace(/:\d+$/, '').toLowerCase();
  return { host, path: m[2] };
}

// The host is one of these domains or a subdomain of one.
const onDomain = (...domains) => ({ host }) =>
  domains.some((d) => host === d || host.endsWith(`.${d}`));

// github.com/<owner> and anything under it, including /orgs/<owner>.
const onGitHubOwner = (...owners) => ({ host, path }) => {
  if (host !== 'github.com' && host !== 'www.github.com') return false;
  const [first, second] = path.split('/').filter(Boolean).map((s) => s.toLowerCase());
  return owners.includes(first) || (first === 'orgs' && owners.includes(second));
};

const RULES = [
  { match: onDomain('youtube.com', 'youtu.be', 'fastmail.com'), profile: PERSONAL },
  { match: onGitHubOwner('jstotz'), profile: PERSONAL },

  { match: onGitHubOwner('releasehub-com', 'awesome-release', 'releasehub-samples'), profile: RELEASE },

  // Every other GitHub link, axleauto.ai, axleauto.sentry.io, claude.ai, inngest.com and
  // vercel.com fall through to AxleAuto.
];

function profileFor(href) {
  const link = parse(href);
  const rule = RULES.find((r) => r.match(link));
  return rule ? rule.profile : AXLEAUTO;
}

module.exports = { profileFor };
