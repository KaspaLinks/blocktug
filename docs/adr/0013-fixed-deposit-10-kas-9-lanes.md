# 0013 – Fixed deposit of 10 KAS, split into 9 lanes

- **Status:** Accepted; changes the amounts from ADR 0005 (the maximum stays 10 KAS)
- **Date:** 2026-11-29

## Context

A child pull can land in the block after its parent at the earliest. For 10 pulls per second the pulls therefore run in parallel over several UTXOs (lanes). Because of the storage mass from KIP-9, the deposited amount determines how many lanes a single split transaction can create: at most 4 from 2 KAS, at most 9 from 10 KAS.

Measurement on Testnet-10 on 2026-11-29 (spike v0.1.1, Mac/Safari, each a 10 s burst at 10 pulls per second):

| Lanes × chain depth | in a block per s | send → block p50 / p95 | only in grace period |
|---|---|---|---|
| 4 × 2 | 6.9 | 0.78 / 1.86 s | 0 |
| 4 × 3 | 7.9 | 1.29 / 1.78 s | 0 |
| 9 × 2 | 9.6 | 1.02 / 1.80 s | 12 |
| 9 × 3 | 10.0 | 1.08 / 1.73 s | 4 |

With the previous rule "2 to 10 KAS" (CONTEXT, question 10 of the grilling session), a player with a larger deposit would be faster in a duel. That is unfair.

## Decision

- **Every player deposits exactly 10 KAS.** Less does not start a session; a surplus goes straight back to the return address (ADR 0005).
- The session wallet splits the deposit in **one transaction with 9 equal lanes**.
- Each lane is a chain with **chain depth 3**: at most 3 pulls per lane may be in flight without being in a block yet.
- There are no more lanes, not even with a surplus. That way every player has the same top speed.

## Consequences

- Cost of a session (at the minimum fee rate): splitting ≈ 0.08 KAS, a full round of 300 pulls ≈ 0.49 KAS, payout with 9 inputs ≈ 0.01 KAS. The rest of the 10 KAS goes back.
- 10 KAS is a higher hurdle than 2 KAS. For the audience (the Kaspa community, see CONTEXT.md, "Scope") that is acceptable. The starter funds via claim link in the duel invite (ADR 0008) are accordingly 10 KAS.
- The measurement comes from Testnet-10 with 0.8 to 1.3 s to the block. The time has to be checked on mainnet. If it is clearly shorter there, fewer lanes may be enough, and this decision can be revisited with a smaller fixed deposit.
- Up to 12 % of a burst's pulls only landed in the grace period. The 2 s from ADR 0012 are enough (none were lost after that).
