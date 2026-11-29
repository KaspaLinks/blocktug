# CLAUDE.md – BlockTug

BlockTug ist ein Tauzieh-Spiel auf Kaspa: Jeder Zug ist eine echte Transaktion, und das Spiel zeigt, wie schnell Kaspa ist (10 Blöcke pro Sekunde). Es läuft später unter blocktug.kaspalinks.com und wird über Kaspa Links beworben. Zielgruppe der ersten Version ist die Kaspa-Community.

## Erst lesen

1. `CONTEXT.md`: Spielregeln, **verbindliches Glossar**, Messergebnisse, offene Fragen
2. `docs/adr/README.md`: alle Entscheidungen. Ersetzte ADRs (z. B. 0006) nicht mehr umsetzen.

## Arbeitsweise

- Docs, UI-Texte und Commit-Nachrichten auf **Deutsch**, Code-Bezeichner auf Englisch. Die Zuordnung steht unten.
- Begriffe genau wie im Glossar verwenden. Neue Begriffe erst ins Glossar, dann in den Code.
- Jede Entscheidung mit Abwägung bekommt eine neue ADR (`docs/adr/NNNN-titel.md`, Status, Kontext, Entscheidung, Folgen) und eine Zeile in `docs/adr/README.md`. Wird eine alte ersetzt, bekommt sie den Status „Ersetzt durch NNNN“.
- Neue Messungen gehören mit Datum, Gerät und Netz in `CONTEXT.md`.

| Glossar | Code |
|---|---|
| Zug | `pull` |
| Runde | `round` |
| Sprint / Duell | `sprint` / `duel` |
| Seil | `rope` |
| Session-Wallet | `sessionWallet` |
| Sitzung | `session` |
| Einzahlung / Auszahlung | `deposit` / `payout` |
| Rückgabe-Adresse | `returnAddress` |
| Spur / Kettentiefe | `lane` / `chainDepth` |
| Bestätigt (im Block) | `confirmed` |
| Nachlauf | `grace` |
| Duell-ID / Einladungslink | `duelId` / `inviteLink` |

## Sicherheit (nicht verhandelbar)

- **Standardnetz ist Testnet-10.** Transaktionen auf Mainnet nur nach ausdrücklicher Rückfrage beim Menschen.
- Niemals Schlüssel, Seeds oder `.env`-Dateien committen. Der Spike speichert den Testnet-Schlüssel unverschlüsselt. Für die App gilt ADR 0005: nicht exportierbarer WebCrypto-Schlüssel in IndexedDB.
- Strenge Content Security Policy, keine fremden Skripte zur Laufzeit (ADR 0005).
- Restguthaben geht immer an die Rückgabe-Adresse (ADR 0004), nie an die Absenderadresse.

## Kaspa-SDK: Erkenntnisse aus dem Spike

- SDK: `kaspa-wasm32-sdk` v2.1.0, Build `web/kaspa-core` (in `spike/kaspa/`). Bezug: GitHub-Release `kaspanet/rusty-kaspa` v2.1.0, Asset `kaspa-wasm32-sdk-v2.1.0.zip`. Die npm-Pakete `kaspa`/`kaspa-wasm` sind veraltet (vor Crescendo).
- Gebühr: `calculateTransactionFee(net, tx, 1)` auf der **unsignierten** Transaktion. Danach `updateTransactionMass(net, tx, 1)` **vor** `signTransaction`. Die Mindest-Feerate ist 100 Sompi/Gramm (seit Toccata).
- Die Storage Mass (KIP-9) hängt von den Output-Beträgen ab. Beim Aufteilen die Gebühr deshalb iterieren (siehe `splitInto` in `spike/spike.js`). Outputs unter etwa 0,2 KAS sind teuer.
- Ein Kind-Zug kann frühestens in den Block nach seinem Elternteil. Darum gibt es Spuren (ADR 0013). Pro Spur strikt nacheinander an den Node geben, sonst kommt das Kind vor dem Elternteil an.
- `block-added`-Benachrichtigungen enthalten `verboseData.transactionIds`. Daran erkennen wir „im Block“. `utxos-changed` signalisiert die Annahme.
- Parallele Blöcke teilen sich oft einen DAA-Score. Die Blockrate von Testnet-10 schwankt (gemessen 5 bis 10 pro Sekunde).

## Befehle

```bash
# Spike lokal (WASM braucht einen Webserver)
cd spike && python3 -m http.server 8000   # http://localhost:8000
```

Live: https://kaspalinks.github.io/blocktug/spike/ (GitHub Pages, Branch `main`, Root)

## Nächste Schritte

1. Spike am Handy laufen lassen (Frage 4 in `CONTEXT.md`).
2. App-Grundgerüst unter `app/` (Vite + TypeScript, statisch, ADR 0007), SDK-Logik aus dem Spike in Module überführen: `sessionWallet`, `lanes`, `chainWatcher`, `scoring` (ADR 0012).
3. Sprint-Modus: Rückgabe-Adresse → Einzahlung 10 KAS (QR + KasWare-Knopf) → 9 Spuren → Runde (300 DAA + 20 Nachlauf) → Ergebnis → Auszahlung.
4. Seil-Anzeige mit geglätteter Animation (Züge kommen gebündelt an).
5. Duell nach ADR 0011, danach Bestenliste-Backend (ADR 0007), dann Mainnet-Messung und Deployment auf blocktug.kaspalinks.com (ADR 0009).

## Commits

Kurze deutsche Betreffzeile, darunter das Warum. Nicht auf `main` pushen, ohne dass der Mensch es will.
