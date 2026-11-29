# 0009 – BlockTug läuft unter blocktug.kaspalinks.com

- **Status:** Angenommen
- **Datum:** 2026-11-29

## Kontext

BlockTug soll vom Vertrauen in KaspaLinks profitieren. Gleichzeitig enthält es ein Session-Wallet mit Schlüssel im Browser-Speicher (ADR 0005). Ein Fehler im Spiel darf KaspaLinks nicht gefährden und umgekehrt.

## Entscheidung

BlockTug läuft auf der Subdomain **blocktug.kaspalinks.com**.

## Folgen

- Eigene Origin: IndexedDB, localStorage und Service Worker sind von kaspalinks.com getrennt.
- KaspaLinks darf keine Cookies mit `Domain=.kaspalinks.com` setzen, die für BlockTug lesbar wären (und umgekehrt). Das muss beim Deployment geprüft werden.
- Eigene, strenge Content Security Policy für die Subdomain (siehe ADR 0005).
- Ein Ausfall oder Fehler von BlockTug steht trotzdem unter der Marke KaspaLinks. Die Seite kennzeichnet BlockTug deshalb als eigenes Projekt aus dem KaspaLinks-Umfeld, mit eigenem Hinweis auf Risiken.
