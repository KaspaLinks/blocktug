# 0017 – The round shows a 3D scene with figures; the 2D rope stays as a fallback

- **Status:** Accepted; extends ADR 0005 and 0016
- **Date:** 2026-11-29

## Context

The maintainer wanted the round to look "really cool": in 3D, with figures pulling the rope. Until then the round showed a flat rope on a 2D canvas. Constraints: the strict CSP (no third-party scripts at runtime, ADR 0005), phones as the main device, the WASM SDK signing up to 10 pulls per second at the same time, and players who have "reduce motion" turned on in their system.

## Decision

- The round shows a **3D scene with three.js 0.187.0** (MIT). The library is **bundled** and loaded as a separate chunk only once the lanes are ready. Nothing comes from third-party servers at runtime.
- **Two teams of three figures each**, built only from primitives (capsules, spheres), without external models or images. On the left the player's own team in the accent colour, on the right the other side; in a sprint the personal best is semi-transparent.
- The scene reflects the rope deflection from ADR 0016. Whoever leads leans far back, whoever loses is pulled forward. Confirmed pulls make the own team jerk, with dust at their feet. When the personal best's value rises, its team jerks.
- **Fallback to the 2D rope** when the browser cannot do WebGL, loses the WebGL context, or "reduce motion" is set.
- The block band stays flat below the scene. It shows the network (10 blocks per second); the scene shows the game.
- **Finale** after the round, before the result appears (3.5 to 4.3 s): the winners pull the rope over their line, let go and jump for joy. The losers topple forward into the dust one after another. If the player wins, confetti rains down and the personal best's figures fade. On a tie or an aborted round both teams just straighten up. After 1 s the finale can be skipped by tap, click or space bar; not before, so that hammering on "Pull" does not swallow it. In the 2D fallback the finale only shows the heading.

## Consequences

- The build grows by about 560 KB (141 KB gzipped) for the scene. At 11.5 MB (4.6 MB gzipped) the Kaspa SDK is still the largest part.
- Every round builds a new scene and releases the WebGL context right at the end.
- **Not measured yet:** the frame rate on phones while the SDK is signing at the same time (question 4 in `CONTEXT.md`). If it stutters there, there will be fewer figures or a switch for the 2D rope.
- For the duel (ADR 0011) the other side then becomes a second, fully coloured team.
