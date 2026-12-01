# 0027 – Phone without Wi-Fi: mainnet test through a Cloudflare quick tunnel

- **Status:** Accepted; deviates for one test from ADR 0019 (mainnet only locally)
- **Date:** 2026-11-30

## Context

The maintainer wanted to test on mainnet on a phone but was not on Wi-Fi. That rules out `npm run dev:lan` (ADR 0021). The options were:

- a Cloudflare quick tunnel with a random public address `https://….trycloudflare.com`,
- the phone's hotspot, with the Mac connecting to it.

The maintainer explicitly chose mainnet through the tunnel. cloudflared was already installed.

## Decision

- `npm run dev:tunnel-mainnet` starts its own dev server in mode `tunnel-mainnet` on port **3450**, mainnet. `npm run dev:tunnel` (port 3440) is the same for Testnet-10.
- In the tunnel modes Vite allows host names under `.trycloudflare.com`. HMR runs over port 443.
- The tunnel comes from `cloudflared tunnel --url http://localhost:3450`. It only runs for the duration of the test; `caffeinate` keeps the Mac awake that long.
- The tunnel points to a separate worktree, not to the main checkout. Changes there therefore do not reload the page on the phone.
- The maintainer deposits, plays and pays out personally. Development tooling never sends mainnet transactions (as in ADR 0019).

## Consequences

- **Risk to the balance:** a quick tunnel's address changes on every start. The session wallet's key lives in the phone's browser under exactly that address (ADR 0005) and cannot be exported. If the tunnel goes away before the payout and the page reloads, the key can no longer be reached.
  - Rules for the test: keep the page open, finish with "End and pay out", do not close the Mac's lid.
  - If the tunnel fails, do not reload the page. The loaded page can pay out without the server.
- Public: whoever knows the random address can open the page and play with their own money. Files outside the project are blocked; checked with `~/.ssh` and `/etc/passwd`, both 403.
- Permanent access needs a named tunnel with a fixed address or the deployment (ADR 0009, 0024). Then the risk of a changing address no longer applies.
