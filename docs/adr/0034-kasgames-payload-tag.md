# 0034 – Payload tag `kasgames:` for all game transactions

- **Status:** Accepted; replaces the `BT1:` payloads from ADR 0011 (proposal) and 0020
- **Date:** 2026-11-30

## Context

The maintainer wants KasGames transactions to be easy to recognise, for example so that kaspa.stream can label them as "KasGames". Until then they carried `BT1:z:sprint` (pull) and `BT1:s:NN` (shot). "BT1" means nothing to outsiders.

## Decision

- Every game transaction's payload starts with **`kasgames:`**:
  - A pull in Tug of War: `kasgames:tug`
  - A shot in the Shooting Gallery: `kasgames:shot:NN` with two-digit points, e.g. `kasgames:shot:24`
- Mainnet ranked rounds append `:<round-commitment>` to these tags. Keep matching by the `kasgames:` prefix. The fee estimate includes the full payload for ranked rounds.
- A pull's fee is calculated with the longest payload (`kasgames:shot:99`). It is therefore enough for every pull and every shot. A pull now costs 1,656 g, i.e. 165,600 sompi or 0.001656 KAS, instead of 1,648 g. That is 0.000008 KAS more.
- Older transactions keep `BT1:`. Anyone evaluating the chain (leaderboard per ADR 0007) has to know both prefixes.

## Consequences

- Every explorer that shows payloads as text shows a readable `kasgames:…`.
- For kaspa.stream to label the transactions explicitly as "KasGames", kaspa.stream has to build that itself, e.g. through a rule "payload starts with `kasgames:`". The maintainer can ask kaspa.stream for it (repo `kaspa-stream/explorer`).
- The duel (ADR 0011) will also use `kasgames:`, e.g. `kasgames:ready:<duel-id>`.
