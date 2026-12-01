# 0004 – The remaining balance goes to a return address given up front

- **Status:** Accepted
- **Date:** 2026-11-29

## Context

After a session there is a remaining balance in the session wallet. With QR deposits (ADR 0003) the sender address may belong to an exchange or to a wallet with rotating addresses. A refund sent there can get lost. KasLand had exactly this problem and explicitly warned about it.

## Decision

- Before depositing, the player enters a **return address** (`kaspa:` address). With KasWare it is filled in automatically with the connected address.
- At the end of a session the game **automatically** pays out the entire remaining balance minus the fee to the return address.
- The game checks the address for a valid format and the right network (mainnet vs. testnet) before it even shows the deposit address.

## Consequences

- The UI has to say clearly: "Don't have it refunded to an exchange. Enter your own wallet address."
- The payout is a transaction with one output to the return address. It has to work with many small UTXOs too (consolidation, mind the mass limits).
- What happens when a session breaks off (tab closed, phone locked, crash) is decided separately.
