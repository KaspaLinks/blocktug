# 0020 – Shooting Gallery as the second game: every click a shot, points by accuracy

- **Status:** Accepted; extends ADR 0002, 0006, 0012 and 0018; hit detection and landscape layout extended by ADR 0025
- **Date:** 2026-11-30

## Context

The maintainer felt something was missing in Tug of War: the opponent is one's own personal best, and Kaspa only works in the background. The goal was a game in which you can see that Kaspa keeps up however fast you click. The choice fell on a fairground shooting gallery: every click a shot, the more accurate the more points, plus a leaderboard. Continuous fire was explicitly not wanted; every shot needs its own click.

## Decision

- **Second game mode, the Shooting Gallery**, next to Tug of War. Both use the same session, the same lanes and the same rules for round, grace period and cap (ADR 0012, 0013). After getting ready and after every round the player picks the game.
- **Every click on the gallery is a shot and a transaction**, including a miss. Holding down does not keep firing, and there is no key for shooting. At most 10 shots per second (ADR 0006), 300 per round.
- **Targets:** three rows of targets on conveyor belts, small and fast at the top (multiplier 3), large and slow at the bottom (multiplier 1). Rings count 10, 8, 6, 4, 2 points from the inside, times the multiplier. The field has a fixed aspect ratio (720 × 480) and is built from a number derived from the round's DAA start.
- **The hit is decided at the click, it counts in the block.** Hit and points are fixed as soon as the player clicks. Points only count, however, once the shot is in a block by the end of the grace period (ADR 0002). Until then the target belongs to that shot; a second shot does not hit it. Once in a block, the target flips over and stands up again after 1.6 s. If the shot is rejected, the target is free again.
- **Kaspa's speed as a game element:** the cork flies until the transaction is in a block, and the points appear with the measured time ("+24, 0.41 s"). The corks on the counter are the magazine: as many as may be in flight at once (lanes × chain depth, i.e. 27). Every confirmation gives one back. The chaser lights on the awning blink with every block on the network.
- **Payload `BT1:s:NN`** with the shot's points, two digits. It is shorter than `BT1:z:sprint`, so a pull's fee is enough. That way every shot's points can be read in the explorer. (Since ADR 0034: `kasgames:shot:NN`.)
- **Leaderboard in the browser only for now:** the best 10 rounds per network, with points, hits and accuracy. Interrupted rounds do not get in. A shared leaderboard follows with ADR 0007.
- Drawing happens on a **2D canvas** (pixel-exact hits, runs on every device). three.js stays with Tug of War.

## Consequences

- The browser computes the hits. For a shared leaderboard one can verify that the shots are real and in a block in time and which points they carry, but not whether they were really aimed that way. Anyone who wants to cheat can write points into the payload. ADR 0007 has to solve this or name it openly.
- On a phone the gallery is 343 × 229 pixels, and the top row is 26 pixels across. Playable, but tight. The phone test shows whether a taller gallery is needed in portrait mode.
- A miss costs the same fee as a hit. Wild clicking uses up more balance, not more points.
- The name BlockTug now only fits Tug of War. Whether the game gets renamed is open (settled by ADR 0024).
