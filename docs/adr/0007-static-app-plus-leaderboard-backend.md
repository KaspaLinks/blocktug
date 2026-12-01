# 0007 – Static web app + public nodes, a mini backend only for the leaderboard

- **Status:** Accepted
- **Date:** 2026-11-29

## Context

Playing itself needs no server. Session wallet, pulls and scoring run in the browser over a connection to a Kaspa node (ADR 0002, 0006). A global leaderboard, however, has to last longer than the data on the nodes, which is pruned after about 30 hours. We compared three options: no server at all, a mini backend only for the leaderboard, or an own node plus backend.

## Decision

- **Frontend:** a static web app (HTML/TS, e.g. built with Vite) that uses the kaspa-wasm SDK.
- **Nodes:** public nodes through the SDK's resolver (Public Node Network). No own node for now.
- **Backend:** Kaspa Links serves the leaderboard and stores verified scores in its existing PostgreSQL database.
- Mainnet moves carry a round commitment after their usual payload tag. It binds the game, nickname and a random nonce. The browser sends the nickname, nonce and transaction IDs after the round.
- The backend reads the accepted transactions from the indexer, checks their mode, commitment, session and acceptance times, and totals the confirmed pulls or the points in the shot payloads. Each game has a separate paginated ranking of every nickname's session best, including zero scores with accepted moves. Historical browser scores stay available as personal bests.

## Consequences

- If the backend is down, people can still play. Only the leaderboard is missing then.
- The connection to public nodes is a dependency. The client needs reconnecting, switching nodes and a clear indication when there is no connection.
- Public nodes may filter notifications. Whether they deliver block notifications fast enough for the game is first checked by a technical spike on Testnet-10.
- Verification proves the indexed moves and their declared points. Shot aiming and input still run in the browser, so the ranking is for friendly competition.
