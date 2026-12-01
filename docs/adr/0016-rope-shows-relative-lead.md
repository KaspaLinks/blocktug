# 0016 – The rope shows the lead relative to the pulls

- **Status:** Accepted
- **Date:** 2026-11-29

## Context

Until now the rope showed the difference in pulls: a lead of 40 pulls meant "right at the line". In a demo round at 9 pulls per second against a personal best of 150, the rope hit the stop after 10 seconds (78 to 42) and did not move again. For two thirds of the round there was no tension at all. In a duel (ADR 0011) it would be the same.

## Decision

The rope shows the lead **relative to both sides' pulls**:

deflection = (own − opponent) / max(20, (own + opponent) / 2), clamped to −1 to 1.

- A tie sits in the middle.
- The rope only reaches the line when one side has **three times as many** pulls as the other.
- The minimum denominator of 20 keeps the start calm while there are only a few pulls.

## Consequences

- The rope keeps moving for the whole round. Examples: 78 to 42 → 0.6; 195 to 300 → −0.42; 300 to 100 → 1.
- Whoever clearly leads sees the rope far on their side, but only at the line with a very large lead. The line is a display, not a win. Scoring stays as in ADR 0012.
- Every confirmed pull moves the rope further towards one's own side (the glossary entry "Rope" stays valid).
