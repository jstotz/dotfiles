// Whether a space's name fits on its row beside the branch and PR, or wraps and sends
// them to a line beneath it. Herdr's mod API can't measure text, so this estimates
// it from character classes at the sidebar's proportional UI font. Pure: no Herdr
// imports, so tests/my-sidebar-fit.test.ts runs it under bun.

// Average advance per character class, in ems. Estimates err wide, so a name that
// would only just fit wraps rather than truncating.
const NARROW = /[ilj.,:;'!|ft()[\]I1 ]/;
const PUNCT = /[-/_]/;
const WIDE = /[mwMW@%]/;
const UPPER = /[A-Z#&]/;
const DIGIT = /[0-9]/;

/** Estimated width of `text` in pixels at `size` px. */
export function textWidth(text, size) {
  let ems = 0;
  for (const ch of String(text ?? "")) {
    if (NARROW.test(ch)) ems += 0.3;
    else if (PUNCT.test(ch)) ems += 0.4;
    else if (WIDE.test(ch)) ems += 0.86;
    else if (UPPER.test(ch)) ems += 0.68;
    else if (DIGIT.test(ch)) ems += 0.6;
    else if (ch.charCodeAt(0) > 0x2e7f) ems += 1; // CJK and emoji are full-width
    else ems += 0.56;
  }
  return ems * size;
}

/**
 * Whether `name` fits in `room` pixels at `size`, leaving `beside` pixels for what
 * shares its line (the branch's minimum, the PR badge, statuses). An unknown room
 * (the width isn't measured yet) counts as fitting, so rows don't jump on first draw.
 */
export function fitsBeside(name, size, room, beside) {
  if (!(room > 0)) return true;
  // A tenth spare: the font's real widths vary around these averages.
  return textWidth(name, size) * 1.1 <= room - beside;
}
