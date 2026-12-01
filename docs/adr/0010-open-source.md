# 0010 – Open source from the start

- **Status:** Accepted (MIT licence confirmed on 2026-11-29)
- **Date:** 2026-11-29

## Context

For the duration of a session, players entrust their KAS to a session wallet in the browser. Kaspa Links is already open source on GitHub, and the Kaspa community expects verifiable code for wallet-related software.

## Decision

- The repository is **public from the start** on GitHub: `KaspaLinks/blocktug` (renamed to `KaspaLinks/kasgames`, ADR 0037).
- **Licence: MIT.** It is simple, fits a showcase and is common in the Kaspa world. AGPL-3.0 was rejected: it would force operators of modified versions to publish their code, but it also deters contributors.
- Builds are reproducible, and the commit hash of the running version is shown in the game.

## Consequences

- No secrets in the frontend repo. API keys for the leaderboard backend live only in the deployment environment.
- Knowing the code makes it easier to modify the client. Scoring is therefore designed to be recomputable (ADR 0006, 0007) instead of relying on a secret client.
- Security-relevant parts (key management, payout) get tests and their own `SECURITY.md` with a reporting channel.
