# 0043 – Game intros: a few steps before the first round of each game

- **Status:** Accepted
- **Date:** 2026-12-03

## Context

The first-round guide explains each game's scoring and controls in a short sequence. It covers the ring and row multipliers in Shooting Gallery, the opposing team in Tug of War, false starts in Reflex, and green and golden blocks in Block Hunt.

## Decision

- Before a player's **first round of a game**, the guide dialog walks through **four short steps**, each with a small drawing and two sentences. Tug of War and the Shooting Gallery use their game screenshot for the first step.
  - **Shooting Gallery:** the moving targets; rings (10 to 2) and rows (top ×3, middle ×2); every shot is a transaction and counts once it is in a block; shots ready come back when Kaspa confirms them.
  - **Tug of War:** the grey team pulls at the pace of your best (or the starting value of 150); every pull is a transaction; the rope moves when pulls are in a block; beat your best in 30 seconds.
  - **Reflex:** wait for green; too early, a guess under 0.1 s or no tap within 1 s costs 1,000 ms; your tap against Kaspa (yellow blocks while you reacted, teal block with your tap); ten tries, lowest average wins.
  - **Block Hunt:** the steps of ADR 0042.
- Every step has **Back** (or **Close** on the first), **Next**, and **Skip**, which starts the round right away; the last step has **Start round**. On Mainnet the last step and the summary say that the nickname appears on the public leaderboard.
- After a round of a game has been started, its guide opens the **short summary** instead, with a **How it works** button back into the steps. This is stored per game in the browser (`blocktug-<game>-intro-seen`).
- The intros replace `roundGuide` and `reflexGuide`; the texts of the summaries stay as they were.

## Consequences

- New players read what counts before they play; returning players need one click, as before.
- The steps are plain HTML and inline SVG in `src/ui/gameIntro.ts`: no extra requests, and the strict Content Security Policy (ADR 0005) is unaffected.
- Players who played before this change see the steps once more for each game, because nothing was stored yet.
- Changing a rule (points, limits) now means changing the intro text as well.
