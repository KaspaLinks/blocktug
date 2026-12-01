# 0009 – The game runs at blocktug.kaspalinks.com

- **Status:** Accepted; subdomain changed by ADR 0024 (`kasgames.kaspalinks.com`)
- **Date:** 2026-11-29

## Context

The game should benefit from the trust in Kaspa Links. At the same time it contains a session wallet with a key in browser storage (ADR 0005). A bug in the game must not endanger Kaspa Links, and vice versa.

## Decision

The game runs on the subdomain **blocktug.kaspalinks.com** (since ADR 0024: **kasgames.kaspalinks.com**).

## Consequences

- Own origin: IndexedDB, localStorage and service workers are separate from kaspalinks.com.
- Kaspa Links must not set cookies with `Domain=.kaspalinks.com` that the game could read (and vice versa). This has to be checked at deployment.
- An own, strict Content Security Policy for the subdomain (see ADR 0005).
- An outage or bug in the game still sits under the Kaspa Links brand. The page therefore marks the game as a separate project from the Kaspa Links family, with its own note on risks.
