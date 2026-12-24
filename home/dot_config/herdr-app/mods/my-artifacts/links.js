// Links a Markdown artifact can hold to Herdr itself: herdr://space/<id> goes to that
// space, by its ID (`herdr-app ls`) or, failing that, its name.

/** What follows herdr://space/, or null for any other link. */
export function spaceRef(url) {
  const ref = /^herdr:\/\/space\/(.+)$/i.exec(url)?.[1];
  if (!ref) return null;
  try {
    return decodeURIComponent(ref);
  } catch {
    return ref;
  }
}

export function findSpace(ref, spaces) {
  const name = ref.toLowerCase();
  return spaces.find((s) => s.id === ref) ?? spaces.find((s) => s.name.toLowerCase() === name) ?? null;
}
