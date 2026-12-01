# 0021 – A second dev server on Wi-Fi for phones, over HTTPS with a self-signed certificate

- **Status:** Accepted
- **Date:** 2026-11-30

## Context

The maintainer wants to play the game on a phone. That also settles open question 4 in `CONTEXT.md` (performance on phones). The dev server only listens on the Mac's `localhost`; the phone cannot reach it.

`--host` alone is not enough: over `http://192.168.…` the page loads, but the browser does not consider it a secure context. Then `crypto.subtle` is missing and the session wallet's key store (ADR 0005) fails. Without it there is no session, not even in the demo.

In addition, Vite 8 allows only one dev server per project and mode. An HTTPS server on port 3400 would lock out the desktop app's browser pane, which rejects self-signed certificates.

## Decision

- `npm run dev:lan` starts a second dev server in mode `lan` on port **3420**. It listens on all network interfaces and speaks HTTPS only. Testnet-10 and `?demo` work as on port 3400.
- Because of its own mode it runs next to `npm run dev` (port 3400, Mac, browser pane). It has its own Vite cache (`node_modules/.vite-lan`) so the two do not get in each other's way. Since 2026-11-30 the same applies to `npm run dev:mainnet` (mode `mainnet`, port 3410, cache `node_modules/.vite-mainnet`).
- `vite.config.ts` creates the certificate itself with openssl: EC P-256, valid for 397 days, for `localhost`, `127.0.0.1` and the Mac's current IPv4 addresses. It lives in `app/.cert/` and is listed in `.gitignore`. If the Wi-Fi address changes, it is regenerated on the next start.
- No new dependency, so neither `@vitejs/plugin-basic-ssl` nor mkcert. No custom root certificate authority is installed either, neither on the Mac nor on the phone.
- This gives no mainnet on the phone. That would need its own variant, and mainnet stays "only after asking" per ADR 0019.

## Consequences

- On first visit the phone shows a certificate warning that has to be accepted once:
  - Safari: "Show Details" → "visit this website"
  - Chrome: "Advanced" → "Proceed to …"
- A different port and protocol mean a different origin. Sessions, keys and leaderboard on the phone are separate from `localhost:3400`.
- The dev server, including the source code, is reachable from the whole Wi-Fi network. Only start it on your own Wi-Fi, never on other networks.
- Whether HMR works on the phone over wss with the self-signed certificate is untested. Without HMR, reload by hand after changes.
- The browser pane does not open port 3420 (certificate). Keep using port 3400 on the Mac.
