# KasGames spike (Testnet-10)

A test page that checks the open technical questions from `../CONTEXT.md` against the real Testnet-10. It is neither a game nor production code.

## Running it

The page needs a web server, because the browser does not load the WebAssembly module from `file://`.

```bash
cd spike
python3 -m http.server 8000
# then in the browser: http://localhost:8000
```

For a phone, serve the page through GitHub Pages (or another static host).

## Steps

1. **Network & blocks** (no balance needed): block notifications per second, transaction IDs, payloads, DAA pace.
2. **Signing** (no balance needed): time per pull on the device.
3. **Fund the session wallet:** about 10 tKAS from the faucet to the address shown.
4. **Cost & first pull:** mass, fee, time to block and to acceptance.
5. **Pull sequence A:** 10 chained pulls.
6. **Pull sequence B:** split, optionally double, then 10 s at 10 pulls per second (compare chain depth 1 to 3).
7. **Payout** to your own `kaspatest:` address.
8. **Copy the report** and hand it back.

## Contents

- `index.html`, `spike.js`: the test page
- `kaspa/`: kaspa-wasm32-sdk v2.1.0, build `web/kaspa-core` (ISC licence, see `kaspa/LICENSE`)
- `vendor/qrcode.js`: qrcode-generator 1.4.4 (MIT, Kazuhiko Arase)

The session wallet's key is stored **unencrypted** in `localStorage`. That is only acceptable for testnet.
