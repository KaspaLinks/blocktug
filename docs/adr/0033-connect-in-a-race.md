# 0033 – When connecting, the resolver and known nodes run at the same time

- **Status:** Accepted; extends ADR 0030
- **Date:** 2026-11-30

## Context

On `kasgames.kaspalinks.com` (ADR 0032) it took the maintainer about 20 seconds until the game was connected to a node. Under ADR 0030 the app first asked the resolver and waited up to 9 seconds. Only then did it try known nodes, one after another. With hanging resolvers and a slow node, 20 seconds added up quickly.

The Kaspa module was not the bottleneck. Caddy serves it compressed, 4.7 MB with gzip and 4.4 MB with zstd instead of 11.4 MB. After that it comes from the cache, because the file names carry hashes and are cached for a year.

## Decision

- The main node is connected **in a race**: the resolver and the two best known nodes at the same time. The best are the ones that last worked in this browser, then the fixed list. The first node that is ready wins. To be ready it has to be synced on the right network, have a UTXO index and have confirmed the DAA, block and (if needed) UTXO subscriptions.
- If none is ready, the remaining known nodes also run at the same time.
- Each attempt has nine seconds in total for connecting and subscribing. Invalid, hanging or losing candidates are disconnected. With kaspa-wasm, `free()` leaks while a call is running.
- Only the winner delivers events to the game. If a UTXO subscription added later fails or is still open after five seconds, the watchdog picks a new main node.

## Consequences

- Measured before the readiness check, on 2026-11-30 on Testnet-10 in the dev server:
  - New visitor without remembered nodes: node after 208 ms, page ready after 3.6 s. The rest is module loading in the dev server.
  - Returning visitor: node after 477 ms, page after 0.65 s.
- On start the app briefly opens up to three connections. After that one stays for subscriptions and two for sending (ADR 0026).
- How fast it is on mobile networks on an iPhone has not been measured yet.
