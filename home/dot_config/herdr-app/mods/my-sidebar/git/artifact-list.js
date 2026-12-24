// The Artifacts tab's list and pins, without Herdr: claude.ai artifacts and local
// files as one kind of row, search, pin order, and which files changed since I
// last saw them. A row's id is its link or its path.

export const isMarkdown = (path) => /\.(md|markdown|mdx)$/i.test(path);

const DOC = "Claude Doc";

/** Both of herdr-artifacts' lists (--all, --files) as rows, newest first. */
export function toRows(claude, files) {
  const remote = (claude ?? []).map((a) => {
    const about = a.description && a.description !== DOC ? a.description : null;
    const kind = a.description === DOC || a.url.includes("/code/artifact/") ? "Doc" : "Page";
    return {
      id: a.url,
      title: a.title ?? about ?? `${kind} ${a.url.split("/").pop().slice(0, 8)}`,
      description: a.title ? about : null,
      kind,
      at: Date.parse(a.last) || 0,
    };
  });
  const local = (files ?? []).map((f) => ({
    id: f.path,
    title: f.title,
    description: f.description,
    kind: "File",
    local: true,
    at: f.modified,
  }));
  return [...local, ...remote].sort((a, b) => b.at - a.at);
}

/** The rows holding every word typed, in the title, description, kind or link/path. */
export function search(rows, text) {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return rows;
  return rows.filter((r) => {
    const hay = `${r.title} ${r.description ?? ""} ${r.kind} ${r.id}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

/** Pins with their rows' current titles; one whose row is unknown keeps the title it was pinned with. */
export function pinnedRows(pins, rows) {
  const byId = new Map(rows.map((r) => [r.id, r]));
  return pins.map((p) => byId.get(p.id) ?? { ...p, missing: true });
}

/** The pins with the one at `from` moved to `to`. */
export function movePin(pins, from, to) {
  if (from === to || !pins[from] || !pins[to]) return pins;
  const next = [...pins];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

/** A local file changed since I saw it. A millisecond's slack: times come from two readers. */
export const isUnseen = (row, seen) => Boolean(row.local) && !row.missing && row.at > (seen[row.id] ?? 0) + 1;

export function ago(at, now = Date.now()) {
  const s = Math.max(0, (now - at) / 1000);
  if (!at) return "";
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}
