# 0019 – The first real test runs locally on mainnet, not on Testnet-10

- **Status:** Accepted; deviates from ADR 0001 for one test
- **Date:** 2026-11-30

## Context

ADR 0001 says to test on Testnet-10 first. So far, however, the app had only run against the simulated chain (`?demo`). For the first test on Testnet-10, 10 tKAS were missing: the faucet gives out too little per day. On 2026-11-30 the maintainer decided to test directly on mainnet with 10 real KAS instead.

Checked beforehand (2026-11-30, read-only or without spending):

- Public mainnet nodes behind the resolver run rusty-kaspa 2.0.1 and 2.1.0. Their fee estimate is 100 sompi/gram in every tier, as on Testnet-10. A pull therefore costs 0.001648 KAS on mainnet too.
- An app pull with a payload that tries to spend a non-existent coin is rejected by three mainnet nodes only as an orphan ("orphan where orphan is disallowed"). So the nodes read format, mass and payload of the pulls. Nothing was spent.

## Decision

- The test runs in the local dev server with `npm run dev:mainnet` on port **3410**. A different port means a different origin: keys and sessions are kept separate from Testnet-10 (port 3400).
- The maintainer deposits, plays and triggers the payout personally. Development tooling only sets things up, observes and evaluates; it never sends mainnet transactions.
- On mainnet a clear notice is shown at the top: real KAS, every pull costs a fee.
- No deployment. The public launch stays with ADR 0001.

## Consequences

- Cost of the test: splitting (about 0.08 KAS), about 0.49 KAS per full round, payout. The rest goes to the maintainer's return address.
- Risk: a bug the demo does not show could leave funds stuck in the session wallet. The key stays in the browser (30 days, ADR 0014), and the payout can be repeated after a fix. So do not clear the browser data of `localhost:3410` until the payout is done.
- The measurements (block time, rejections, frame rate) go into `CONTEXT.md` with date and network. They apply to mainnet, not to Testnet-10.
- The explorer for mainnet stays explorer.kaspa.org. The site sits behind a Cloudflare check that normal browsers pass.
