# BlockTug Spike (Testnet-10)

Eine Testseite, die die offenen technischen Fragen aus `../CONTEXT.md` gegen das echte Testnet-10 prüft. Das ist kein Spiel und kein Produktionscode.

## Starten

Die Seite braucht einen Webserver, weil der Browser das WebAssembly-Modul nicht von `file://` lädt.

```bash
cd spike
python3 -m http.server 8000
# dann im Browser: http://localhost:8000
```

Fürs Handy die Seite über GitHub Pages (oder einen anderen statischen Host) ausliefern.

## Ablauf

1. **Netz & Blöcke** (ohne Guthaben): Block-Benachrichtigungen pro Sekunde, Transaktions-IDs, Payloads, DAA-Takt.
2. **Signieren** (ohne Guthaben): Zeit pro Zug auf dem Gerät.
3. **Session-Wallet aufladen:** etwa 10 tKAS aus dem Faucet an die angezeigte Adresse.
4. **Kosten & erster Zug:** Mass, Gebühr, Zeit bis Block und bis Annahme.
5. **Zugfolge A:** 10 verkettete Züge.
6. **Zugfolge B:** aufteilen, optional verdoppeln, dann 10 s mit 10 Zügen pro Sekunde (Kettentiefe 1 bis 3 vergleichen).
7. **Auszahlung** an eine eigene `kaspatest:`-Adresse.
8. **Bericht kopieren** und zurückgeben.

## Inhalt

- `index.html`, `spike.js`: die Testseite
- `kaspa/`: kaspa-wasm32-sdk v2.1.0, Build `web/kaspa-core` (ISC-Lizenz, siehe `kaspa/LICENSE`)
- `vendor/qrcode.js`: qrcode-generator 1.4.4 (MIT, Kazuhiko Arase)

Der Schlüssel des Session-Wallets liegt **unverschlüsselt** in `localStorage`. Das ist nur für Testnet vertretbar.
