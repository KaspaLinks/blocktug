# 0038 – Laptop layout: rounds and results use the width of the screen

- **Status:** Accepted
- **Date:** 2026-12-01

## Context

On a laptop (e.g. 1710 × 980 CSS pixels) the rounds and the result stayed in a 720 px column. The Shooting Gallery range was 688 × 459 px, and the pull log of the result made the narrow column very long. The lobby pages (start, step 2, choose a game) were already 1160 px wide; step 1 was not.

## Decision

From 1000 px width and 600 px height:

- **Shooting Gallery:** the range is as big as the window height allows (up to 1280 px wide); points, clock, numbers and hint sit in a 300 px column beside it. On 1710 × 980 the range is about 1185 × 790 px. Full screen (ADR 0028) and the phone landscape layout (ADR 0025) stay as they are.
- **Tug of War:** 1160 px wide; the 3D scene grows with the window height (270 to 480 px); Pull and the four numbers sit side by side.
- **Result:** two columns: score, leaderboard and buttons on the left, the pull log on the right. On wide screens the pull log starts open; a redraw keeps the player's choice.
- **Step 1** is as wide as step 2: the form on the left, "What happens next" on the right (hidden on phones).

## Consequences

- Phones and narrow windows look the same as before; only the result markup got wrappers (same order on phones).
- The Shooting Gallery canvas scales with its CSS size (backing store follows `devicePixelRatio`), so hits stay exact at any size.
