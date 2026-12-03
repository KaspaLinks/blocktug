# 0041 – Reflex: a reaction game where every tap is a transaction

- **Status:** Accepted (prototype on 2026-12-01, for everyone since 2026-12-01)
- **Date:** 2026-12-01

## Context

A reaction game shows the player's reaction time alongside the time Kaspa takes to include that tap in a block. Reflex uses about ten transactions per round. Tug of War and the Shooting Gallery can send up to 300.

## Decision

- **Reflex** is a third game in the game choice, running in the same session with the same lanes.
- A round has **10 tries**. The pad waits a random 1.2–3.5 s, turns green, and the player taps (or presses Space). The reaction is the time from the signal to the tap event.
- **Every valid tap is one transaction** with the payload `kasgames:rx:NNN`, the reaction in ms (capped at 999), so the result is visible on the chain. A tap before green (false start), a tap less than 100 ms after green (a guess, not a reaction) or no tap within 1 s counts **1,000 ms** and sends nothing. A valid reaction is therefore always 100–999 ms and fits the payload, and Kaspa Links computes the same average from the chain as the game shows.
- After each try the pad shows the reaction, how many blocks Kaspa made meanwhile, and how long the tap took into a block. The block band marks the first block with the tap in teal; that block is the time shown. On Mainnet the same transaction often lands in several parallel blocks; those repeats get a teal outline.
- **Score:** the average over all ten tries including penalties; lower is better. The leaderboard in the browser stores the average and the best try (`REFLEX_BOARD`, score = −average).
- **Public leaderboard (ADR 0007):** on Mainnet a Reflex round is ranked like the other games. Every tap carries the round commitment after its tag (`kasgames:rx:243:<commitment>`), and after the round the browser reports the nickname, nonce and transaction IDs to Kaspa Links. The backend reads the reaction from each accepted payload and computes the same average: the sum of the valid reactions plus 1,000 ms for each of the ten tries without an accepted tap, divided by ten. The Reflex ranking is sorted ascending. A Reflex round may span up to 150 s on the chain, since the pauses between tries make it longer than the 30-second games.
- **Trackable like the other games:** the result lists every try with its transaction and an explorer link (kaspa.stream), links the session wallet, and offers the tries as a CSV file (`kasgames-reflex-<DAA>.csv`, columns like the pull log plus the reaction and the payload).
- Reflex is in the game choice for everyone. The prototype switch `?reflex=1` is gone.
- **Gift links (ADR 0040)** offer Reflex as the third game since 2026-12-01. The taps are ordinary pulls from the gift lanes, and the rest goes back to the giver right after the round, like after the other games. Ten taps use far less than the gift's budget of one round.

## Consequences

- A round costs about 10 × 0.00166 KAS, far less than the other games. The fixed 10 KAS deposit is still needed because the session is shared; a Reflex-only session could later work with a much smaller deposit.
- The comparison is honest but uneven: a person reacts in about 0.2–0.4 s, a transaction needs about 0.5–1 s into a block. The "blocks meanwhile" figure makes the speed tangible either way.
- Kaspa Links accepts `reflex` rounds and `kasgames:rx:NNN` payloads. The backend has to be deployed before the game, or the reports of Reflex rounds are rejected and dropped.
- The reaction in the payload is what the browser measured. A player could send fake taps with a script; the backend can only check that the taps are real, accepted transactions of one session with the round commitment. The same holds for the points of the Shooting Gallery.
