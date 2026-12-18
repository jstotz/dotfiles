// A pull request as the sidebar and the bottom bar both draw it: its state's icon, its
// number in the state's colour, and beside the number its checks (or a purple check
// once merged). One look everywhere, so a PR reads the same wherever it shows.
//
// Colour convention, for PRs here and for anything new that shows work in progress
// (agents already follow it through the theme's blocked / working / done colours):
//
//   red     take action. On a PR's number: it waits on me (fix checks, resolve
//           conflicts, review, reply), but not for a merge alone, which reads as done.
//           On the checks marker: the action is a failed check.
//   yellow  waiting on something. On a number: on someone else (a reviewer, the
//           author). On the marker: on automation (a dot while checks run, the
//           spinner only while it is in the merge queue). This is the theme's
//           working colour, as an agent at work is.
//   green   done or nothing pending, on my own PR: ready to merge, or no one's move
//           (queued or set to auto-merge included). On the marker: checks passed,
//           or a double check once they have and it is set to auto-merge.
//   grey    step back: someone else's PR that's no one's move, or a draft, whoever's
//           move it is (drafts aren't interesting yet).
//   purple  merged (the theme's magenta), faded on a stack's lower layers.
//
// The number is about people and the marker about automation. Neither says why in
// words: the hover card (PRHover) names who it waits on and what's wrong. Colours come from
// prAppearance and checksAppearance (git/pr-status.js) and prMarker below.
import { div } from "gpui-kit";
import { h_flex, v_flex, HoverCard } from "gpui-base";
import { prAppearance, checksAppearance } from "../git/pr-status.js";
import { checksSummary } from "../git/checks.js";
import { prTurns, turnText } from "../git/turn.js";
import { TEXT, Icon } from "./ui.js";

// How much a stack's merged layers fade, so the open work stands out.
export const MERGED_FADE = 0.55;

/**
 * What goes beside a PR's number: its checks while open, a spinner while it is in
 * the merge queue, a green double check while it waits to auto-merge with its
 * checks passed, a purple check once merged.
 */
export function prMarker(pr, t) {
  if (pr.state === "MERGED") return { icon: "check", color: t.ansi5 };
  const queue = pr.state === "OPEN" && pr.mergeQueueEntry;
  if (queue && queue.state !== "UNMERGEABLE") return { icon: "spinner", color: t.working ?? t.ansi2, spin: true };
  const checks = checksSummary(pr);
  // Set to auto-merge with its checks passed: a second check, as GitHub merges it itself.
  if (pr.state === "OPEN" && pr.autoMergeRequest && checks?.state === "passed") return { icon: "check-check", color: t.ansi2 };
  return checksAppearance(checks, t);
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

/**
 * A PR's hover card, in place of a plain tooltip: its mark and title, its repository and
 * state, its checks one colour each, whose move it waits on (red mine, yellow someone
 * else's), `extra` lines (its branch, say), and a link to it. The pointer can move onto
 * the card, so the link is clickable.
 *
 * Herdr's hover card clamps itself into the window rather than flipping, so near the
 * bottom it slid up over its own trigger. `anchor` picks the side: "top_left" opens it
 * below the trigger, "bottom_left" above. The card swallows pointer events over its
 * trigger, so a caller that wants it to flip judges the side from something around it
 * (cardAbove) and passes the answer in.
 */
export function PRHover(id, trigger, pr, t, { viewer = null, extra = [], anchor = "top_left" } = {}) {
  return HoverCard.new(id).anchor(anchor).open_delay(500).trigger(trigger).content(prCard(pr, t, viewer, extra));
}

// The room a card needs below its trigger: a little more than its usual height (a title
// on two lines, state, checks, two turns, a branch and the link).
const CARD_ROOM = 240;

/** Whether a card for something at window height `y` should open above it, for want of room below. */
export function cardAbove(y) {
  // The global window is GPUI's (gpui-kit's Window), not herdr's window(), which has no size.
  const height = globalThis.window?.viewport_size?.()?.height ?? 0;
  return height > 0 && y + CARD_ROOM > height;
}

function prCard(pr, t, viewer, extra) {
  const status = prAppearance(pr, t, viewer);
  const checks = checksSummary(pr);
  const turns = prTurns(pr, viewer);
  const url = pr.url || `https://github.com/${pr.repository}/pull/${pr.number}`;
  const checkColor = { running: t.working, failed: t.ansi1, cancelled: t.dim, queued: t.dim, passed: t.ansi2, skipped: t.dim };
  const line = () => h_flex().gap(4).items_center().flex_wrap();
  return v_flex()
    .w(320)
    .p(10)
    .gap(6)
    .rounded(7)
    .border_1()
    .border_color(t.border)
    .bg(t.popover)
    .text_size(TEXT.caption)
    .text_color(t.muted)
    .child(
      h_flex()
        .gap(6)
        .items_start()
        .child(PRMark(pr, t, { viewer }))
        .when(Boolean(pr.title), (el) =>
          el.child(div().flex_1().min_w(0).whitespace_normal().font_medium().text_color(t.foreground).child(pr.title)),
        ),
    )
    .child(
      line()
        .child(pr.repository ?? "")
        .child("·")
        .child(div().text_color(status.color).child(status.label)),
    )
    .when(Boolean(checks?.counts?.length), (el) =>
      el.child(
        line()
          .child("Checks:")
          .children(checks.counts.map((c) => div().text_color(checkColor[c.state] ?? t.muted).child(`${c.count} ${c.word}`))),
      ),
    )
    .when(Boolean(checks) && !checks?.counts, (el) => el.child(div().child(checks.text)))
    .children(
      [...turns.filter((x) => x.you), ...turns.filter((x) => !x.you)].map((turn) =>
        div()
          .whitespace_normal()
          .text_color(turn.you ? t.ansi1 : turn.on.length ? t.ansi3 : t.muted)
          .when(turn.you, (d) => d.font_medium())
          .child(turnText([turn], viewer)),
      ),
    )
    .children(extra.filter(Boolean).map((text) => div().text_color(t.dim).truncate().child(text)))
    .child(
      div()
        .id(`${pr.repository}-${pr.number}-open`)
        .text_color(t.accent)
        .cursor_pointer()
        .hover((s) => s.underline())
        .on_click((_e, cx) => cx.open_url(url))
        .child("Open on GitHub ↗"),
    );
}

