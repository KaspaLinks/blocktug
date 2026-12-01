# 0001 – Public launch on mainnet, development on Testnet-10

- **Status:** Accepted; deviated from for the first test in ADR 0019
- **Date:** 2026-11-29

## Context

The games are meant to show how fast Kaspa is. That is only credible with real KAS. At the same time, the transaction logic has to be tested without risking real money. Testnet-10 runs at 10 BPS like mainnet, and tKAS are free from the faucet.

## Decision

- Development and testing happen on **Testnet-10**.
- The first public version runs on **mainnet** with real KAS.
- Players cannot switch networks. Only the developers use testnet (separate build or configuration).

## Consequences

- Before launch there needs to be a test run on Testnet-10 under realistic load (several duels at once).
- Bugs in the session wallet cost real money on mainnet. The payout at the end of a session therefore needs special care (separate decision).
- The cost per round should be visible in the game so nobody is surprised.
