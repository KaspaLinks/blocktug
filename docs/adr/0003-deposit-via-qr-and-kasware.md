# 0003 – Deposit via QR code/address, plus a KasWare button

- **Status:** Accepted
- **Date:** 2026-11-29

## Context

Before playing, KAS have to reach the session wallet. Many people in the community play on their phone and use wallets without a browser API (e.g. Kaspium, Tangem) or send straight from an exchange. KasWare (`window.kasware`) exists as a browser extension. Some mobile wallets with an in-app browser expose the same API too (e.g. Kasanova).

## Decision

- Every session shows the session wallet's address as a **QR code and as text**. Any wallet can deposit.
- If a KasWare-compatible provider is present, there is also a **"Deposit with KasWare" button** (`sendKaspa`), i.e. a single wallet popup per session.
- The client detects that the deposit has arrived through a UTXO subscription on the session wallet's address, not through a response from the wallet.

## Consequences

- With QR deposits the game cannot reliably know the sender address. With exchanges it belongs to the exchange. Where the remaining balance goes at the end therefore needs its own decision.
- A minimum deposit is needed that covers all pulls of a session including fees (set together with the cost model).
- KasWare is optional. The game works without any extension.
