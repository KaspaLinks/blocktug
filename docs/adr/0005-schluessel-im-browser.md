# 0005 – Schlüssel bleibt im Browser, Auszahlung läuft beim nächsten Öffnen automatisch

- **Status:** Angenommen
- **Datum:** 2026-11-29

## Kontext

Eine Sitzung kann jederzeit abbrechen: Tab geschlossen, Handy gesperrt, Akku leer, Absturz. Danach liegt Restguthaben im Session-Wallet. Wir haben drei Wege verglichen:

1. Schlüssel nur im Arbeitsspeicher. Bei einem Abbruch ist das Guthaben verloren.
2. Schlüssel im Browser speichern und beim nächsten Öffnen automatisch auszahlen.
3. Ein Covenant-Sicherheitsnetz wie bei KaspaLinks-Claim-Links: Nach einer Frist gehen die KAS von selbst an die Rückgabe-Adresse, auch wenn das Gerät weg ist.

Pro Runde geht es nur um Cent-Beträge.

## Entscheidung

- Wir nehmen **Variante 2**. Der Schlüssel des Session-Wallets wird zusammen mit der Rückgabe-Adresse im Browser gespeichert (IndexedDB). Verschlüsselt wird er mit einem nicht exportierbaren WebCrypto-Schlüssel.
- Wird das Spiel geöffnet und liegt noch eine unbeendete Sitzung mit Guthaben vor, **zahlt es sofort automatisch an die Rückgabe-Adresse aus**, bevor etwas anderes passiert.
- Es gibt einen **Höchstbetrag pro Einzahlung**, damit bei einem Verlust (Browserdaten gelöscht, Gerät weg) nur wenig verloren gehen kann. Liegt mehr auf dem Session-Wallet, wird der Überschuss sofort zurückgezahlt.
- Variante 3 (Covenant) ist für eine spätere Version vorgemerkt. Dafür lässt sich der Rückgabe-Mechanismus der KaspaLinks-Claim-Links wiederverwenden.

## Folgen

- Löscht jemand die Browserdaten, während Guthaben im Session-Wallet liegt, ist es weg. Die UI weist darauf hin, solange eine Sitzung läuft.
- Die Verschlüsselung schützt nur davor, dass jemand die gespeicherten Daten einfach ausliest. Gegen Schadcode auf der Seite (XSS) hilft sie nicht. Deshalb gilt eine strenge Content Security Policy, und es werden keine fremden Skripte zur Laufzeit geladen.
- Eine Sitzung gilt als beendet, wenn die Auszahlung bestätigt ist. Erst dann wird der Schlüssel gelöscht.
- Sitzungen in mehreren Tabs gleichzeitig müssen sich gegenseitig ausschließen (Lock über BroadcastChannel oder Web Locks API).
