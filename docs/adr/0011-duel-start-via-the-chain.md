# 0011 – Duels are started via the chain, without a server

- **Status:** Proposed
- **Date:** 2026-11-29

## Context

Duels come about through an invite link (see glossary). Both clients need to learn the opponent's session address and when the round starts. According to ADR 0007 there is only a backend for the leaderboard, no game server.

## Decision (proposal)

1. The challenger creates a random **duel ID**. The invite link contains it: `kasgames.kaspalinks.com/#duel-<id>`.
2. Once both session wallets have deposited, each client sends a **ready transaction** to itself. Its payload is `kasgames:ready:<duel-id>` (prefix per ADR 0034; originally `BT1:ready:`).
3. Each client watches new blocks and looks for this payload. From the inputs of the transaction it finds, it learns the opponent's session address.
4. The round starts at the **DAA score of the block with the second ready transaction + 50** (about 5 seconds of countdown) and lasts 300 DAA scores.
5. Pulls are self-transfers of the session wallet. Optionally they carry the duel ID in the payload so they can be recognised in the explorer.

## Consequences

- Both clients compute start, end and score from the same chain data and therefore reach the same result.
- The duel ID is on the chain in plain text. Whoever knows it can watch but not join: only the first two ready addresses count.
- Depends on whether public nodes deliver block notifications including payloads quickly enough (spike in CONTEXT.md).
- A payload slightly increases a transaction's mass. The cost is measured on Testnet-10.
