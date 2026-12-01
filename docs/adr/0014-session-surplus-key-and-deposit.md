# 0014 – A small surplus stays in the session, keys are kept for 30 days, the deposit survives a reload

- **Status:** Accepted; refines ADR 0005 and 0013
- **Date:** 2026-11-29

## Context

While building the sprint mode, three cases came up that ADR 0005 and 0013 do not settle clearly:

1. **Surplus:** ADR 0013 requires every surplus above 10 KAS to go back immediately. Because of KIP-9, however, an output costs 10¹² / amount (sompi) grams of storage mass. A refund output of 0.1 KAS alone would have 100,000 g, more than a transaction may have. In the split transaction (9 lanes ≈ 80,800 g) an extra output only fits from about 1 KAS (≈ 90,900 g). A separate refund step would have the same problem.
2. **Reload during the deposit:** on a phone, you switch to the wallet app to pay. Mobile browsers often evict the tab from memory and reload it when you come back. Under ADR 0005 the game would immediately refund the 10 KAS that just arrived, and the player would have to deposit again.
3. **Late deposits:** a deposit can arrive after cancelling or after the payout (an exchange with a delay, "send again" in the wallet). If the key has been deleted by then (ADR 0005: "Only then is the key deleted"), the money is lost.

## Decision

1. **A surplus of 1 KAS or more** goes to the return address right away as an extra output of the split transaction. **A smaller surplus** is spread evenly over the 9 lanes and comes back with the payout. The number of lanes stays 9, so the top speed is the same for everyone.
2. **A session in the deposit phase** resumes after a reload. If 10 KAS are there, it continues directly with splitting. The player can cancel and return whatever has arrived. After the split, active sessions resume under the updated ADR 0005.
3. After the payout, a session's encrypted record stays in the browser for **30 days**. On startup the game checks closed sessions and returns any late deposits to their respective return addresses. It removes empty closed sessions after the retention period.

## Consequences

- A player who deposits 10.5 KAS gets the 0.5 KAS back only at the end. The UI says so on the deposit page.
- A remainder below about 0.11 KAS cannot be paid out (storage mass above the limit). With the fixed deposit this only happens if someone sends less than 10 KAS and then cancels.
- The list of stored sessions grows by at most one per session and 30 days. Every start queries their balances one by one from the node.
- A session counts as finished when the payout is in a block and the address's UTXO set is empty. Rejected payouts (e.g. because the last pulls are still in the mempool) are retried up to eight times.
