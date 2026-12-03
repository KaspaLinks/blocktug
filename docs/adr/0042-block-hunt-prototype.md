# 0042 – Block Hunt: Kaspa's own blocks are the targets

- **Status:** Accepted (prototype on 2026-12-03, for everyone with the public leaderboard since 2026-12-03)
- **Date:** 2026-12-03

## Context

Block Hunt makes the network's block rate visible by using real Kaspa blocks as targets. When a block includes an earlier hit, the player can shoot that block for a bonus.

## Decision

- **Block Hunt** is a fourth game. It runs as a round of 30 seconds in the same session, with the same lanes, the same countdown and grace period, the same pull log and the same limit of 300 shots as the Shooting Gallery (ADR 0012, 0020).
- **Targets:** every block the node reports during the round flies across the field from right to left for about three seconds. Height, speed and wobble come from the block hash, so every player sees the same path for the same block. Blocks without a hash in the notification are left out.
- **Kinds and points:**
  - an ordinary block: 1 point,
  - a block that holds one of the player's own hits: 3 points (the hit came back as a target). Only hits count, not misses: in the first demo rounds every shot made its block an own target, so shooting wildly turned most blocks into bonus targets (2026-12-03),
  - a golden block, whose hash starts with `00` (about one in 256, so about one per round at ten blocks per second): 10 points. Golden wins over own.
- **Intro:** Before the first round, four short steps explain the targets, hits, green blocks, and golden blocks. Each step can be skipped. After the first round, the game opens a short summary with a way back into the steps. ADR 0043 extends this to all games.
- **Shots:** every tap is a shot and a transaction, like in the Shooting Gallery. A hit is fixed at the tap, but it counts only once the shot is in a block within the round or its grace period.
- **Payload:** `kasgames:bh:` plus the first four hex characters of the target's block hash, `kasgames:bh:miss` for a miss, and `kasgames:bo:` plus the four characters for a hit on a block that carries one of the player's own hits. All are 16 characters, the length the fee is already calculated for, so the fee per transaction does not change. On a ranked Mainnet round the round commitment follows, as in the other games (ADR 0007).
- **For everyone (2026-12-03):** Block Hunt is in the game choice for everyone, also in gift rounds (ADR 0040). The prototype switch `?blockhunt=1` is gone. Like the other games it has a public leaderboard on Kaspa Links: the browser reports the round, Kaspa Links reads every counted shot's tag from the accepted transaction and adds up the points (a block 1, `bo:` 3, a prefix starting with `00` 10, a miss 0), highest first. The leaderboard in the browser keeps the top 10 (`BLOCKHUNT_BOARD`), and the result offers the share card.

## Consequences

- A full round costs about as much as a Shooting Gallery round (up to 300 × 0.00166 KAS).
- Testnet-10 shows fewer targets, because its block rate varies (5 to 10 per second measured).
- The public score uses the shot tags from accepted transactions. Kaspa Links also checks green and golden bonuses against indexed blocks in the background. Those observations are recorded separately from the public score. The hit itself is measured in the browser.
- Kaspa Links needed a new mode `blockhunt`, including a migration of the database constraint on `mode` (a lesson from Reflex, ADR 0041). Kaspa Links has to be deployed before the game, or the reports of Block Hunt rounds are rejected.
