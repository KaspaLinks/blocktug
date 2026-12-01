# 0015 – After a rejected pull the lane keeps going; rejections do not count against 300

- **Status:** Accepted; refines ADR 0012 and 0013
- **Date:** 2026-11-29

## Context

A demo round against the simulated chain (`app/src/dev/demoChain.ts`) with 5 % rejected pulls showed three weaknesses:

1. After a rejection, the lane rested until the end of the round. With 9 lanes, all lanes were idle after about 10 rejections, and the player only reached 205 instead of 300 pulls.
2. Rejected attempts counted against the limit of 300 sent pulls. Every rejection therefore cost the player a pull.
3. A new pull from the same output is byte-identical to the rejected one and has the same transaction ID. In scoring it overwrote the rejected attempt: the demo node rejected 17 pulls, the score showed 2.

## Decision

- After a rejection, **a lane only rests until its queue is empty.** Children of the rejected pull fail along with it; that counts as one incident. Afterwards the lane continues from the last accepted output (`lastGood`). Accepted but not yet confirmed pulls keep occupying the chain depth.
- After **3 incidents** in a round the lane rests until the next round. That way a node that rejects everything does not spiral.
- The client stops at **300 sent pulls not counting rejections**. Rejected attempts do not count.
- The round stores **every attempt separately**. For confirmation in a block, the last attempt per transaction ID counts.

## Consequences

- A rejection briefly costs the player one of 9 lanes, but no pull. In the demo with 5 % rejections: 301 attempts, 288 scored, 13 rejected.
- The "Lanes" display shows during the round how many lanes can currently pull.
- If the node actually accepted a "rejected" pull, the retry from the same output fails as a double spend. After 3 incidents the lane rests, and after the round the game reads the lanes fresh from the UTXO set anyway.
- Whether and how often real nodes reject pulls has not been measured yet. That belongs in the first real round on Testnet-10.
