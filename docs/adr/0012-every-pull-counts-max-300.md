# 0012 – Every confirmed pull counts, at most 300 per round, with a 2 s grace period

- **Status:** Accepted, supersedes ADR 0006
- **Date:** 2026-11-29

## Context

ADR 0006 limited scoring to at most one pull per DAA score. The measurement on Testnet-10 on 2026-11-29 (spike, test 5) disproved this rule:

- 100 pulls sent, 100 in a block, i.e. a real 10 per second.
- Under ADR 0006 only **16** of them counted.
- First, miners batch several waiting transactions into the same block, because block templates are not rebuilt for every block. Second, parallel blocks often share a DAA score: in test 1, 321 blocks came on only 231 distinct DAA scores.
- The time send → in a block was 600 ms (p50) and 1.26 s (p95). Pulls from the last second of a round therefore only land after it has ended.

The old rule thus penalised the network's behaviour, not the player.

## Decision

- **Every confirmed pull counts** (ADR 0002 stays), however many land in the same block or DAA score.
- **At most 300 pulls per player and round.** That is 10 per second on average and caps scripts.
- **Window:** pulls count whose block has a DAA score in **[start, start + 300 + 20)**. The extra 20 DAA scores (about 2 s) are the **grace period**: by then, pulls sent shortly before the end have landed.
- After the end of the round (start + 300 as the client sees it), the official client sends no more pulls and keeps throttling to 10 per second.

## Consequences

- A modified client can still push pulls in during the grace period, but only up to the cap of 300. Since nothing is at stake, we accept that.
- The rope shows confirmed pulls immediately. After the end of the round it keeps moving briefly during the grace period. The UI announces this ("The last pulls are landing …").
- The score stays recomputable from chain data (ADR 0007): session address, start DAA score and each pull's block DAA score are enough.
- Metric in the spike: "countable under ADR 0012" instead of "distinct DAA scores".
