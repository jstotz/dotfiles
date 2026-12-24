// How the sidebar's tabs fit its width: first with less padding, then Automations as
// its icon, then Artifacts too. `need` is the width in px that holds them, badges and
// dots of two digits included.
const WITH_AUTOMATIONS = [
  { need: 472, pad: 10, artifacts: true, automations: true },
  { need: 432, pad: 6, artifacts: true, automations: true },
  { need: 350, pad: 6, artifacts: true, automations: false },
  { need: 0, pad: 6, artifacts: false, automations: false },
];
const WITHOUT = [
  { need: 356, pad: 10, artifacts: true },
  { need: 324, pad: 6, artifacts: true },
  { need: 0, pad: 6, artifacts: false },
];

/** The same object for every width that fits alike, so a change of it is a change to redraw. */
export const tabFit = (width, automations) =>
  (automations ? WITH_AUTOMATIONS : WITHOUT).find((f) => width >= f.need);
