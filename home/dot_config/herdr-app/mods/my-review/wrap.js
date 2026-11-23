// Word wrap for diff rows ("Wrap long lines" in the header's ⋯ menu). The
// panel wraps rows itself, at a column count worked out from the panel's width
// and the code font's advance, so each row's height is known before it is drawn.

// Where each visual line of `text` starts, at most `cols` characters per line.
// A line breaks after its last space when that space sits in the line's back
// half, else mid-word.
export function breaks(text, cols) {
  const out = [0];
  if (!(cols >= 1)) return out;
  for (let start = 0; text.length - start > cols;) {
    let end = start + cols;
    const space = text.lastIndexOf(" ", end - 1);
    if (space >= start + Math.floor(cols / 2)) end = space + 1;
    out.push(end);
    start = end;
  }
  return out;
}

// A row's highlighted spans ({ text, cls }) cut into visual lines of at most
// `cols` characters each; a span crossing a break is split, keeping its class.
export function wrapSpans(spans, cols) {
  const cuts = breaks(spans.map((s) => s.text).join(""), cols);
  if (cuts.length === 1) return [spans];
  const lines = cuts.map(() => []);
  let pos = 0, line = 0;
  for (const s of spans) {
    for (let off = 0; off < s.text.length;) {
      while (line + 1 < cuts.length && pos + off >= cuts[line + 1]) line++;
      const end = line + 1 < cuts.length ? Math.min(s.text.length, cuts[line + 1] - pos) : s.text.length;
      lines[line].push({ ...s, text: s.text.slice(off, end) });
      off = end;
    }
    pos += s.text.length;
  }
  return lines;
}
