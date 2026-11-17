// A repository's own favicon, for its spaces' avatars in place of the letter tile.
//
// Read from the repo's main branch with git, on the machine that holds it, so it
// needs no network and a worktree shares its repo's lookup. The image is copied
// under the app's data/ folder (images must live in the app's folder, and only files
// under mods/ hot-reload a mod), named for its blob, and remembered in shared state so
// every copy, and the next start, shows it at once. Module code is shared by every
// copy of this mod: one lookup runs at a time, whichever copy asks.
//
//   my-sidebar.repo-favicons  { repo: path }
//     repo  a checkout's `repo` from readCheckout: JSON [machine, its .git folder]
//     path  the image, relative to the app's folder; null when the repo has none
import { exec, shared, setShared, appHome, checking } from "herdr";

const KEY = "my-sidebar.repo-favicons";
const FOLDER = "data/my-sidebar/favicons";
// Asking git is cheap; this is how soon a favicon committed to main shows.
const RECHECK_MS = 10 * 60 * 1000;
// A favicon travels from another machine as base64 in an argument: keep it small.
const MAX_REMOTE_BASE64 = 512 * 1024;

// favicon.*, favicon-32x32.png, apple-touch-icon.png, and the icon Next.js and
// friends take from app/, public/ or static/.
const ICON =
  /(?:^|\/)(?:favicon[^/]*|apple-touch-icon[^/]*)\.(?:svg|png|ico)$|(?:^|\/)(?:app|public|static)\/icon\.(?:svg|png)$/i;
// Icons that belong to something else in the repo: dependencies, tests, examples, docs.
const ELSEWHERE =
  /(?:^|\/)(?:node_modules|vendor|third[_-]?party|tests?|__tests__|spec|fixtures?|examples?|samples?|demos?|mocks?|docs?|storybook|templates?|\.github)\//i;

const depth = (folder) => folder.split("/").length - 1;

// Within one folder: a vector, then the big touch icon, then the largest PNG, then .ico.
function rank(path) {
  const name = path.slice(path.lastIndexOf("/") + 1).toLowerCase();
  if (name.endsWith(".svg")) return name.startsWith("favicon") ? 0 : 1;
  if (name.startsWith("apple-touch-icon")) return 2;
  if (name.endsWith(".png")) return 4 - Math.min(Number(/(\d+)x\d+/.exec(name)?.[1] ?? 16), 999) / 1000;
  return 5;
}

/**
 * The repo's favicon among its file paths, or null. The folder nearest the root wins,
 * then the one with the fullest set (a real site ships several sizes; a stray icon
 * in a tool's folder is alone), then by name; within it, the best format.
 */
export function pickFavicon(paths) {
  const folders = new Map();
  for (const path of paths) {
    if (!ICON.test(path) || ELSEWHERE.test(path)) continue;
    const folder = path.slice(0, path.lastIndexOf("/") + 1);
    folders.set(folder, [...(folders.get(folder) ?? []), path]);
  }
  const [best] = [...folders].sort(
    ([a, x], [b, y]) => depth(a) - depth(b) || y.length - x.length || a.localeCompare(b),
  );
  return best ? best[1].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))[0] : null;
}

// The main branch: the local branch origin's HEAD names, else main or master, else
// their remote copies, else whatever is checked out. Then its candidate icons, as
// "<blob> <path>" lines.
const LIST_ICONS = `
cd "$1" || exit 1
name=$(git symbolic-ref --quiet --short refs/remotes/origin/HEAD 2>/dev/null)
name=\${name#origin/}
for ref in \${name:+refs/heads/$name refs/remotes/origin/$name} refs/heads/main refs/heads/master \\
  refs/remotes/origin/main refs/remotes/origin/master HEAD; do
  git rev-parse --verify --quiet "$ref^{commit}" >/dev/null && break
done
git ls-tree -r -z "$ref" | tr '\\0' '\\n' |
  grep -iE '^[0-9]+ blob [0-9a-f]+\t(.*/)?(favicon|apple-touch-icon|icon)[^/]*\\.(svg|png|ico)$' |
  sed -E 's/^[0-9]+ blob ([0-9a-f]+)\t/\\1 /' || true
`;

async function lookup(repo) {
  const [on, gitDir] = JSON.parse(repo);
  const listed = await exec("sh", ["-c", LIST_ICONS, "sh", gitDir], { on });
  if (listed.code !== 0) throw new Error(listed.stderr.trim() || `exited ${listed.code}`);
  const blobs = new Map(
    listed.stdout
      .split("\n")
      .filter(Boolean)
      .map((line) => [line.slice(line.indexOf(" ") + 1), line.slice(0, line.indexOf(" "))]),
  );
  const path = pickFavicon([...blobs.keys()]);
  if (!path) return null;

  const blob = blobs.get(path);
  const ext = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
  // GPUI's loader may not read .ico; macOS converts it, elsewhere it's tried as it is.
  const shown = `${blob.slice(0, 16)}.${ext === "ico" ? "png" : ext}`;
  const dir = `${appHome()}/${FOLDER}`;
  const have = await exec("test", ["-s", `${dir}/${shown}`]);
  if (have.code === 0) return `${FOLDER}/${shown}`;

  const raw = `${dir}/${blob.slice(0, 16)}.${ext}`;
  let copied;
  if (!on) {
    copied = await exec("sh", ["-c", 'mkdir -p "$(dirname "$3")" && git -C "$1" cat-file blob "$2" > "$3"', "sh", gitDir, blob, raw]);
  } else {
    const encoded = await exec("sh", ["-c", 'git -C "$1" cat-file blob "$2" | base64', "sh", gitDir, blob], { on });
    if (encoded.code !== 0) throw new Error(encoded.stderr.trim() || `exited ${encoded.code}`);
    if (encoded.stdout.length > MAX_REMOTE_BASE64) return null;
    copied = await exec("sh", ["-c", 'mkdir -p "$(dirname "$2")" && printf %s "$1" | base64 -d > "$2"', "sh", encoded.stdout, raw]);
  }
  if (copied.code !== 0) throw new Error(copied.stderr.trim() || `exited ${copied.code}`);
  if (ext === "ico") {
    const converted = await exec("sips", ["-s", "format", "png", raw, "--out", `${dir}/${shown}`]).catch(() => null);
    if (converted?.code !== 0) return `${FOLDER}/${blob.slice(0, 16)}.ico`;
  }
  return `${FOLDER}/${shown}`;
}

const asked = new Map(); // repo -> when it was last looked up, this run
let busy = false;

export const favicons = {
  /** The image path for a checkout's `repo`, relative to the app's folder, or null. */
  path(repo) {
    return repo ? (shared(KEY)?.[repo] ?? null) : null;
  },

  /** Looks up the first of these repos that is due, if no lookup is running. Returns at once. */
  want(repos, cx) {
    if (busy || checking()) return;
    const now = Date.now();
    const repo = [...new Set(repos)].find((r) => r && !(now - (asked.get(r) ?? 0) < RECHECK_MS));
    if (!repo) return;
    busy = true;
    asked.set(repo, now);
    cx.spawn(async () => {
      let path;
      try {
        path = await lookup(repo);
      } catch (error) {
        // Unreachable machine, moved repo: keep what it showed, and ask again later.
        console.warn(`my-sidebar: favicon for ${repo}: ${error.message}`);
        return;
      } finally {
        busy = false;
      }
      const known = shared(KEY) ?? {};
      if ((known[repo] ?? null) !== path) setShared(KEY, { ...known, [repo]: path });
    });
  },
};
