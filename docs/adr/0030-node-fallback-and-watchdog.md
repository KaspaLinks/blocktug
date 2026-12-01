# 0030 – Known nodes as a fallback, a watchdog reconnects

- **Status:** Accepted; extends ADR 0007 and 0026
- **Date:** 2026-11-30

## Context

On an iPhone the maintainer saw the game sometimes stuck on "disconnected". The same evening the Kaspa resolvers (`*.kaspa.stream`, `*.kaspa.green`, `*.kaspa.blue`, `*.kaspa.red`) answered with Cloudflare 520/521 or not at all. The app then hung on "connecting".

Until then everything depended on the resolver: if the connection dropped, the app waited until the SDK found a node through it by itself. A node that stays connected but no longer delivers anything was not noticed at all. That had already happened once in the afternoon.

Addressed directly, however, all ten nodes the app had used that day were reachable and synced:

- Testnet-10: `vector-10.kaspa.green`, `quark-10.kaspa.red`, `boson-10.kaspa.red`, `electron-10.kaspa.blue`, `electron-10.kaspa.stream`, `proton-10.kaspa.stream`
- Mainnet: `kate.kaspa.red`, `leah.kaspa.red`, `eva.kaspa.green`, `ivy.kaspa.green`

## Decision

- **Order when connecting the main node:** first the resolver (9 s time limit), then the nodes that last worked in this browser, then a fixed list (`chain/knownNodes.ts`), directly by URL. If the resolver has just failed, the app goes straight to the known nodes for one minute. The same applies to the extra nodes (ADR 0026). (Since ADR 0033 these run in a race.)
- **Watchdog (every 2 s):** it reconnects when the connection has been gone for 4 s or no DAA score has arrived for 8 s. When the page comes back from the background or the browser reports the network is back, it checks immediately and waits only 3 s for a DAA score. Events from an old client are ignored.
- The browser remembers working nodes (`localStorage`, at most 8, only `wss://` of the right network).

## Consequences

- Measured on 2026-11-30 on Testnet-10 while the resolvers were disrupted: connected after 6.3 s, directly via `quark-10`. After a deliberately disconnected main node the app was connected again after 5.2 s (to `vector-10`), and the DAA score kept running.
- The fixed list ages. If nodes go away, it has to be maintained. The remembered nodes help with that.
- While the main node reconnects, no block notifications arrive. Pulls from that time can end up as "not seen in a block" although they are in a block. Sending continues through the extra nodes (ADR 0026).
