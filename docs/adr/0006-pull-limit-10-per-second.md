# 0006 – At most 10 pulls per second, enforced in scoring

- **Status:** Superseded by [ADR 0012](0012-every-pull-counts-max-300.md) on 2026-11-29. The measurement showed that "one pull per DAA score" penalises batched blocks.
- **Date:** 2026-11-29

## Context

Without a limit, whoever uses a script wins the duel, and the cost per round cannot be planned. A limit in the client alone does not help, because a modified client can send any number of transactions. We compared 5/s (tapping speed), 10/s (one pull per block) and no limit.

## Decision

- The limit is **10 pulls per second and player**. That matches Kaspa's block rate.
- It is enforced **in scoring, not only in the client**: per player, **at most one pull per DAA score** counts. A round covers 300 DAA scores, so at most 300 pulls count per player and round.
- In addition, the official client throttles to 10 pulls per second so that nobody pays fees for pulls that do not count.

## Consequences

- Per player and round there are at most about 300 transactions. Roughly estimated, at the minimum fee since Toccata (100 sompi/gram) that is about 0.6 KAS. The exact value is measured on Testnet-10 and shown in the game.
- Auto-clickers give an advantage up to the limit. We accept that because nothing is at stake.
- Every client can recompute the score from chain data itself. No referee server is needed for that.
