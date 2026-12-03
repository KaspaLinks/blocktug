# KasGames app

Static web app (Vite + TypeScript) with Tug of War, Shooting Gallery (ADR 0024), Reflex (ADR 0041), and Block Hunt (ADR 0042). Runs on **Testnet-10** by default.

```bash
npm ci
npm run dev     # http://localhost:3400, demo without a network: http://localhost:3400/?demo
npm test
npm run build          # Testnet-10 build in dist/
npm run build:mainnet  # Mainnet build in dist/
```

The production site serves the static build alongside the public KasGames API for activity stats and leaderboards.

The Content Security Policy is set in a `<meta>` tag (see `vite.config.ts`). When deploying, also send it as an HTTP header, together with `frame-ancestors 'none'`.

The SDK's WebAssembly module (`vendor/kaspa/kaspa_bg.wasm`, 11.4 MB, 4.6 MB gzipped) is loaded at start. The server should serve it compressed and with a long cache lifetime.
