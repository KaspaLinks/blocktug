# 0005 – The key stays in the browser and open sessions can resume

- **Status:** Accepted
- **Date:** 2026-11-29
- **Updated:** 2026-12-01

## Context

A session can break off at any time: tab closed, phone locked, battery dead, crash. Afterwards there is a remaining balance in the session wallet. We compared three options:

1. Key only in memory. If the session breaks off, the balance is lost.
2. Store the key in the browser and pay out automatically on the next visit.
3. A covenant safety net like Kaspa Links claim links: after a deadline the KAS go back to the return address by themselves, even if the device is gone.

Each round is only about cents.

## Decision

- We store the session wallet's key in the browser (IndexedDB) together with the return address. A non-extractable WebCrypto key encrypts it.
- The original recovery flow paid out unfinished sessions at startup. Safari can reload a tab after time in the background, so the game now resumes open sessions and rebuilds active lanes from the current UTXOs.
- The player starts a payout with **End and pay out** or by returning funds from the deposit step. The game saves that choice before submitting a transaction so it can finish the payout after a reload.
- There is a **maximum per deposit**, so that only a little can be lost (browser data cleared, device gone). If more sits on the session wallet, the surplus is refunded right away.
- Option 3 (covenant) is earmarked for a later version. The refund mechanism of Kaspa Links claim links can be reused for it.

## Consequences

- If someone clears their browser data while there is a balance in the session wallet, it is gone. The UI points this out while a session is running.
- The encryption only protects against someone simply reading the stored data. It does not help against malicious code on the page (XSS). That is why a strict Content Security Policy applies and no third-party scripts are loaded at runtime.
- A session counts as finished once the session wallet has no remaining UTXOs. The key stays for 30 days for late deposits, as described in ADR 0014.
- Sessions in several tabs at once have to exclude each other (lock via BroadcastChannel or the Web Locks API).
