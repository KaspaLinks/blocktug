# 0002 – A pull counts as soon as it is in a block

- **Status:** Accepted
- **Date:** 2026-11-29

## Context

The game has to define when a pull counts as confirmed. There are three possible moments:

1. **Sent:** the transaction was handed to a node. That is instant but proves nothing.
2. **In a block:** the transaction is in a block in the BlockDAG. At 10 BPS a block arrives about every 100 ms.
3. **Accepted:** the block was included in the main chain (virtual selected parent chain). That comes a little later but is more robust.

The games should make the speed visible without cheating.

## Decision

A pull counts **as soon as its transaction is in a block** (option 2). The game proves this through a node subscription, not through the "transaction sent" signal.

## Consequences

- The client needs a live connection to a Kaspa node (wRPC/WebSocket) to subscribe to blocks or UTXO changes.
- If a pull lands in a block but is later not accepted (conflict, very rare), it still counts. Since nothing is at stake, we accept that.
- For the display we measure the time from sending to the block and show it in the game. That is the actual showcase feature.
