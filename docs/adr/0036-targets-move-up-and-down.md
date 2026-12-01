# 0036 – Shooting Gallery targets move up and down

- **Status:** Accepted; extends ADR 0020 and 0025
- **Date:** 2026-12-01

## Context

The maintainer found the Shooting Gallery a bit too easy. All targets in a row ran at the same height, so you only had to follow horizontally. The suggestion: put the targets at different heights.

## Decision

- **Movement:** every target slowly moves up and down on its pole, each with its own offset. At any moment the targets of a row are therefore at different heights. The lowest point is the row itself; upwards it goes as far as:

  | Row | Lift upwards | Period |
  |---|---|---|
  | top | 26 field units | 1.9 s |
  | middle | 30 field units | 2.6 s |
  | bottom | 34 field units | 3.3 s |

- **The same for everyone:** the offset comes from the same random number as the field (`window.start`). Everyone sees the same thing, which the duel needs too.
- **Hit scoring:** `position()` now also returns the height over time. Hit detection and the compensation for the frame seen (ADR 0025) therefore take the movement into account by themselves.
- **Drawing:** the pole gets longer when the target moves up. The rail stays where it is.

## Consequences

- Points from rounds before this change are not quite comparable. The leaderboard lives only in the browser, so that stays as it is.
- Raised targets of the bottom row pass in front of the middle row's rail. That is visible but does not get in the way of aiming.
- Whether it feels too hard on a phone will only show in the next round played there. Lift and period live in `ROWS` and are easy to adjust.
