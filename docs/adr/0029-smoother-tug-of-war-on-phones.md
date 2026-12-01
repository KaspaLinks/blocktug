# 0029 – Tug of War on phones: fewer pixels in the 3D scene, the counter counts up, "on the way"

- **Status:** Accepted; extends ADR 0017
- **Date:** 2026-11-30

## Context

The maintainer played Tug of War on an iPhone through the tunnel (ADR 0027). It stuttered a bit. The "You" counter lagged behind and after a few presses jumped, for example by 8 and then by 7.

Findings:

- **The counter** only shows pulls that are already in a block (glossary: *Confirmed*). It gets its values once per rendered frame. If the phone manages few frames per second, several confirmations arrive at once and the number jumps. On top of that, confirmations generally arrive in batches: on mainnet on 2026-11-30 the median gap between two block notifications was 66 ms, the maximum 459 ms.
- **The block notifications themselves are light.** On mainnet a block contains 1.2 transactions on average. On the Mac the event loop stayed below 3 ms of delay. The load is in rendering.
- **The 3D scene** rendered at double pixel density with antialiasing. On the iPhone (pixel density 3) that is a lot of pixels per frame.
- **It could not be measured on the iPhone.** The desktop app's browser pane throttles frames as soon as it is in the background.

## Decision

- **Touch devices** render the 3D scene at a pixel density of at most 1.5 and without antialiasing. That is a little over half the pixels, and at high pixel density the difference is barely visible.
- **Slow devices:** if the mean frame time over the first 45 frames of a round is above 28 ms (below about 35 frames per second), the scene switches to a pixel density of 1.
- **The counter** counts up quickly instead of jumping. Below it, it shows how many pulls have been sent but are not in a block yet ("+5 on the way"). That way you can see that every press goes out immediately. Only what is in a block is scored.

## Consequences

- Whether it now runs smoothly on the iPhone will only show in the next round played there.
- If that is not enough, the next steps would be: render the scene at fewer frames per second, or use the 2D rope instead of the 3D scene on phones.
