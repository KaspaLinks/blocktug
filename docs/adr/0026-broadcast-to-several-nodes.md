# 0026 – Every transaction goes to up to three public nodes at once

- **Status:** Accepted; extends ADR 0007 and 0013
- **Date:** 2026-11-30

## Context

Until then every pull and every shot went to exactly one public node, picked by the SDK's resolver. On 2026-11-30 this caused several problems:

- Two resolvers answered with Cloudflare 520/521, a third not at all.
- A mainnet node stopped delivering blocks after connecting. The app only switched after a while.

kaspa-pong by FreshAir08 sends every transaction to up to five nodes. The maintainer wanted to adopt that.

Checked beforehand on Testnet-10 without spending anything: the same transaction object, one that tries to spend a non-existent coin, went to three nodes at once. All three rejected it properly; the SDK had no problem with that. The resolver returns different nodes on repeated queries (5 different ones from 8 queries), and connecting takes about 0.3 s each.

## Decision

- Next to the main node (with subscriptions for DAA, blocks and UTXOs) the app connects up to **two more nodes for sending only**, without subscriptions (`BACKUP_NODES` in `config.ts`). They have to be distinct and synced.
- Every transaction goes to all of them at once (`chain/broadcast.ts`):
  - It counts as accepted as soon as **one** node accepts it.
  - It is only rejected when **all** reject it. Then the main node's error applies.
  - A node that does not answer gives up after 8 s.
- **Order per node:** a child only goes to a node once its parent is done there. Per lane the order is kept (ADR 0013); across lanes everything runs in parallel.
- If the main node is gone, the extra nodes keep sending on their own. A failed extra node is replaced after 10 s. Every step of connecting has a time limit.
- The header shows how many nodes transactions go to (e.g. "Testnet-10 · 3 nodes"). The tooltip lists the addresses.

## Consequences

- A hanging or crashed node no longer costs a pull. A pull can also reach the network faster, because the fastest node counts.
- "Rejected" now means: rejected by all nodes. The rule from ADR 0015 (the lane keeps going) applies unchanged.
- More connections per player put more load on the public nodes. The extra nodes have no subscriptions, though, and sending is capped at 10 transactions per second.
- Block notifications still come only from the main node. If it fails during a round, the pulls still reach the network, but the round may count as interrupted until the SDK has reconnected.
- The demo chain has only one node and stays as it is.
