# 0040 – Gift a round: one round for a friend, locked in a covenant

- **Status:** Accepted
- **Date:** 2026-12-01

## Context

A gift link allows someone to play one round without a wallet. Further rounds require their own deposit. A plain link with a session key would let anyone with the link withdraw all 10 KAS. Kaspa Links already runs claim and escrow covenants on Mainnet. The covenants are written in SilverScript and tested with the consensus engine.

Constraints found along the way:

- A script can enforce "from DAA score X on" (`tx.daa >= X`) but not "before X". The input's DAA score is not usable either: a lane chains up to three pulls, and a coin whose parent is still in the mempool has no DAA score yet.
- After Toccata every input commits a compute budget, and each unit costs 100 grams. The contract needs 10 units for a pull or give-back (one signature check) and none for the keyless return.

## Decision

- **Gift lanes:** the giver deposits exactly 10 KAS as usual, but the split sends the 9 lanes to a P2SH address of `covenant/gift_lane_v1.sil`. The script commits to one hash of its terms (player key, floor, max pull fee, max return fee, deadline, sender script), like Kaspa Links' escrow, so the app builds the address from the compiled template without a compiler.
- **Three paths:**
  - `pull`: signed by the player key; exactly one input and one output, the output goes back into the same lane, the fee is at most `maxPullFee`, and at least `floor` stays in the lane.
  - `giveBack`: signed by the player key; everything goes to the sender's address minus at most `maxReturnFee`.
  - `expire`: no key, from the deadline on; everything goes to the sender, same fee limit.
- **One round:** the floor leaves each lane 42 pulls (300 per round over 9 lanes, plus a quarter for uneven lanes) at the minimum fee rate. That budget, not a time window, limits play. The fee caps are twice the fee at the minimum rate, so the gift still works if fees double.
- **Deadline:** 7 days. After that anyone may return the lanes: the giver's browser does it on its next visit, a friend opening an expired link does it too.
- **Link:** `#gift=` plus base64url JSON with the player key, the sender's address and name and the terms. The fragment never reaches a server. The app takes it out of the address bar at once and keeps it in `sessionStorage` for this tab, so a reload during the round still finds it.
- **Player key:** derived from the funding session's key (`sha256("kasgames:gift-player:v1:…" ‖ session key)`), so the giver's browser can rebuild the link and take the gift back without storing a second secret.
- **Flow:** the friend sees "<name> gifted you a round", may enter a name for the local leaderboard, plays one round of any of the three games (Reflex since 2026-12-01, ADR 0041), and right after it the app gives every lane back to the giver. Then it offers "Play with your own KAS" and a wallet link.
- **Preview switch:** "Gift a round" on the home page only showed with `?gifts=1` (stored in the browser) until the mainnet canary had passed. Gift links work for everyone. Since 2026-12-03 "Gift a round" shows for everyone, on the home page and during a session; the switch is gone. On Mainnet the giveBack path is confirmed; a played gift round was not yet confirmed at that time.
- **Checks before real money:** 24 engine tests (valid paths, theft attempts, budget, fee caps, forged parameters and senders), byte vectors from the compiler for the TypeScript builder, and app-signed transactions verified by the consensus engine.

## Consequences

- A gift pull weighs about 2,253 grams (0.00225 KAS) instead of 1,656; a full gift round costs the giver at most about 0.85 KAS in fees, plus the split and nine returns.
- Whoever holds the link can at worst burn the round's budget as fees; they can never move the KAS anywhere but the lane or the giver.
- Open gifts are listed only in the browser that funded them. If that browser's data is lost, the gift still goes back after the deadline as soon as anyone sends the keyless return (a later Kaspa Links worker job could do it automatically).
- The demo chain does not run scripts; script behaviour is covered by the engine tests, the flow by `app/test/giftSession.test.ts`.
