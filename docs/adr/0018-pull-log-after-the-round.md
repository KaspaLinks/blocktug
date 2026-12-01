# 0018 – After the round a pull log shows every transaction, linked to the explorer

- **Status:** Accepted; extends ADR 0002 and 0012
- **Date:** 2026-11-30

## Context

The games should show that Kaspa handles every press of "Pull" as its own transaction. The maintainer wants players to see and verify this themselves after the round: "I clicked 300 times and made 300 transactions", all traceable in the explorer. Until then the result only showed numbers and a link to the session wallet's address.

Not every press is a pull, though: the client sends at most 10 pulls per second and 300 per round (ADR 0006, 0012), excess input is dropped, and the node can reject pulls (ADR 0015).

## Decision

- Below the result is the **pull log**: one box per pull in sending order, coloured by status (in a block, in the grace period, in a block too late, not seen in a block, rejected). Every box opens the transaction in the explorer. When first shown, the boxes appear at the round's pace, 20 times as fast (not with "reduce motion").
- Above it, the log states honestly how often the button was pressed and how many transactions resulted, with the reason for any difference. Below it: fastest block time, median and the most transactions within one second.
- Expandable: the **list of all pulls** with send time, transaction, block (DAA score, linked via block hash), block time and status, plus a **CSV download**. Rejected pulls are not linked; they are not on the chain.
- For this the round keeps the number of inputs, the start time and the hash of the first block in which a pull was seen. The log is a snapshot from the end of the round; later answers from the node no longer change it.
- The log lives only in memory and disappears on reload. Everything stays verifiable permanently through the session wallet's address in the explorer.
- **The explorer for Testnet-10 is tn10.kaspa.stream.** explorer-tn10.kaspa.org was paused on 2026-11-30 (HTTP 402, "Deployment Paused"). Mainnet stays with explorer.kaspa.org (changed to kaspa.stream by ADR 0028). The paths live in `EXPLORER` in `config.ts`.
- The demo has no links, only a note that the transactions are really signed but exist only in the simulated chain.

## Consequences

- The result gets longer. The list is collapsed and scrolls on its own; the page stays free of horizontal scrolling on phones.
- When the result is redrawn (e.g. when the lanes are ready), the expanded list and its scroll position are kept.
- Kaspa.stream shows the payload as hex. That is why the log shows `4254313a7a3a737072696e74` next to `BT1:z:sprint` (since ADR 0034 the payload is `kasgames:tug`).
- If the explorer goes down again, only `EXPLORER` has to change. The spike still links to explorer-tn10.kaspa.org.
