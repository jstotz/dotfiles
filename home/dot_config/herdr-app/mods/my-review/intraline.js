// Changed-word emphasis for diff rows, like GitHub's: within a run of removed
// lines followed by added lines, the nth removed line is paired with the nth
// added one, the pair is diffed word by word, and the words that differ get
// `emph: true` on their spans so the row draws them on a stronger tint.

// Words, runs of spaces, and single other characters.
const TOKEN = /\w+|\s+|[^\w\s]/g;
// Lines this long, or pairs this different, get no emphasis: a mostly
// rewritten line is clearer with no highlight than with a highlight everywhere.
const MAX_TOKENS = 400, MIN_SAME = 0.4;

// The changed character ranges ([start, end)) of `a` and of `b`, or null when
// the lines share too little to be worth marking.
export function changedRanges(a, b) {
  const x = a.match(TOKEN) ?? [], y = b.match(TOKEN) ?? [];
  if (x.length > MAX_TOKENS || y.length > MAX_TOKENS) return null;
  // Common prefix and suffix first; the LCS runs only on the middle.
  let pre = 0;
  while (pre < x.length && pre < y.length && x[pre] === y[pre]) pre++;
  let suf = 0;
  while (suf < x.length - pre && suf < y.length - pre && x[x.length - 1 - suf] === y[y.length - 1 - suf]) suf++;
  const xm = x.slice(pre, x.length - suf), ym = y.slice(pre, y.length - suf);
  const keepX = new Array(xm.length).fill(false), keepY = new Array(ym.length).fill(false);
  const n = xm.length, m = ym.length;
  if (n && m) {
    const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = xm[i] === ym[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    for (let i = 0, j = 0; i < n && j < m;) {
      if (xm[i] === ym[j]) { keepX[i++] = true; keepY[j++] = true; }
      else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
      else j++;
    }
  }
  const same = (toks, keep) => toks.reduce((s, t, i) => s + (keep[i] ? t.length : 0), 0);
  const kept = same(xm, keepX) + same(ym, keepY) + 2 * x.slice(0, pre).concat(x.slice(x.length - suf)).join("").length;
  if (kept / Math.max(1, a.length + b.length) < MIN_SAME) return null;
  return [ranges(x, pre, keepX), ranges(y, pre, keepY)];
}

// Character ranges of the unkept middle tokens. Two changes with only a run
// of spaces between them become one, so "a b c" → "x y z" is one highlight.
function ranges(toks, pre, keep) {
  const out = [];
  let pos = toks.slice(0, pre).join("").length;
  for (let i = 0; i < keep.length; i++) {
    const end = pos + toks[pre + i].length;
    if (!keep[i]) {
      const last = out[out.length - 1];
      if (last && last[1] === pos) last[1] = end; else out.push([pos, end]);
    } else if (out.length && out[out.length - 1][1] === pos && /^\s+$/.test(toks[pre + i]) && i + 1 < keep.length && !keep[i + 1]) {
      out[out.length - 1][1] = end;
    }
    pos = end;
  }
  return out;
}

// `spans` with each range marked: spans are cut at range edges and the
// pieces inside get `emph: true`.
export function markSpans(spans, rs) {
  if (!rs?.length) return spans;
  const out = [];
  let pos = 0, r = 0;
  for (const s of spans) {
    const end = pos + s.text.length;
    let at = pos;
    while (at < end) {
      while (r < rs.length && rs[r][1] <= at) r++;
      const range = rs[r];
      if (!range || range[0] >= end) { out.push({ ...s, text: s.text.slice(at - pos) }); at = end; break; }
      if (range[0] > at) { out.push({ ...s, text: s.text.slice(at - pos, range[0] - pos) }); at = range[0]; }
      const stop = Math.min(end, range[1]);
      out.push({ ...s, text: s.text.slice(at - pos, stop - pos), emph: true });
      at = stop;
    }
    pos = end;
  }
  return out;
}

// Marks the changed words on `rows` (diffRows' output) in place. `textOf`
// gives the text a row's spans were built from.
export function emphasize(rows, textOf) {
  for (let i = 0; i < rows.length;) {
    if (rows[i].kind !== "-") { i++; continue; }
    const del = i;
    while (i < rows.length && rows[i].kind === "-") i++;
    const add = i;
    while (i < rows.length && rows[i].kind === "+") i++;
    const pairs = Math.min(add - del, i - add);
    for (let k = 0; k < pairs; k++) {
      const a = rows[del + k], b = rows[add + k];
      const rs = changedRanges(textOf(a), textOf(b));
      if (!rs) continue;
      a.spans = markSpans(a.spans, rs[0]);
      b.spans = markSpans(b.spans, rs[1]);
    }
  }
  return rows;
}
