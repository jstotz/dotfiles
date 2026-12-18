// A pull request as the sidebar and the bottom bar both draw it: its state's icon, its
// number in the state's colour, and beside the number its checks (or a purple check
// once merged). One look everywhere, so a PR reads the same wherever it shows.
//
// Colour convention, for PRs here and for anything new that shows work in progress
// (agents already follow it through the theme's blocked / working / done colours):
//
//   red     take action. On a PR's number: it waits on me, for any reason (fix checks,
//           resolve conflicts, review, reply, merge). On the checks marker: the action
//           is a failed check.
//   yellow  waiting on something. On a number: on someone else (a reviewer, the
//           author). On the marker: on automation (checks running, the merge queue's
//           spinner). This is the theme's working colour, as an agent at work is.
//   green   nothing pending: no one's move (a queued or auto-merge PR included), or
//           checks passed.
//   grey    a draft, whoever's move it is: drafts aren't interesting yet.
//   purple  merged (the theme's magenta), faded on a stack's lower layers.
//
// The number is about people and the marker about automation. Neither says why in
// words: the tooltip names who it waits on and what's wrong. Colours come from
// prAppearance and checksAppearance (git/pr-status.js) and prMarker below.
import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { prAppearance, checksAppearance } from "../git/pr-status.js";
import { checksSummary } from "../git/checks.js";
import { prTurns, turnText } from "../git/turn.js";
import { TEXT, Icon } from "./ui.js";

// How much a stack's merged layers fade, so the open work stands out.
export const MERGED_FADE = 0.55;

/**
 * What goes beside a PR's number: its checks while open, a spinner while it waits in
 * the merge queue (GitHub merging it is all that's left), a purple check once merged.
 */
export function prMarker(pr, t) {
  if (pr.state === "MERGED") return { icon: "check", color: t.ansi5 };
  const queue = pr.state === "OPEN" && pr.mergeQueueEntry;
  if (queue && queue.state !== "UNMERGEABLE") return { icon: "spinner", color: t.working ?? t.ansi2, spin: true };
  return checksAppearance(checksSummary(pr), t);
}

/**
 * `pr` may be only { state, number } for a layer GitHub hasn't answered for yet.
 * `viewer`, my login, turns it red when it waits on me (prAppearance).
 * `numberWidth` gives every number in a list the same room, and keeps the marker's
 * 10px slot when there is none, so what follows lines up. `faded`: a merged layer.
 */
export function PRMark(pr, t, { numberWidth = null, faded = false, viewer = null } = {}) {
  const status = prAppearance(pr, t, viewer);
  const marker = prMarker(pr, t);
  return h_flex()
    .flex_none()
    .gap(4)
    .items_center()
    .text_size(TEXT.caption)
    .text_color(status.color)
    .when(faded, (el) => el.opacity(MERGED_FADE))
    .child(Icon(status.icon, 12))
    .child(
      h_flex()
        .gap(3)
        .items_center()
        .child(numberWidth ? div().w(numberWidth).flex_none().child(`#${pr.number}`) : `#${pr.number}`)
        // Running checks show a still dot, as GitHub does: a spinner on every busy PR
        // drew the eye too much. Only a queued PR spins, drawn at 8px in the 10px slot
        // since its circle fills its box where the others use about two thirds.
        .when(Boolean(marker) && !marker?.spin, (el) => el.child(Icon(marker.icon, 10).text_color(marker.color)))
        .when(Boolean(marker?.spin), (el) =>
          el.child(
            div()
              .size(10)
              .flex_none()
              .flex()
              .items_center()
              .justify_center()
              .child(Icon(marker.icon, 8).text_color(marker.color).spin(900)),
          ),
        )
        .when(!marker && Boolean(numberWidth), (el) => el.child(div().size(10).flex_none())),
    );
}

/** A PR's tooltip: its number and title, then its repository and state, checks, and whose move it waits on. */
export function prTooltip(pr, t, viewer) {
  const status = prAppearance(pr, t, viewer);
  const checks = checksSummary(pr)?.text;
  const turn = turnText(prTurns(pr, viewer), viewer);
  const head = pr.title ? `#${pr.number} ${pr.title}` : `#${pr.number}`;
  return [head, `${pr.repository} · ${status.label}`, checks, turn].filter(Boolean).join("\n");
}
