# 0008 – Bewerbung und Anbindung über KaspaLinks

- **Status:** Angenommen
- **Datum:** 2026-11-29

## Kontext

BlockTug soll über kaspalinks.com bekannt werden. KaspaLinks ist nicht-custodial und bietet Payment-Links (Tipps, feste Beträge, Spendenziele), Claim-Links und Claim-Drops (KAS per Link verschicken, nicht abgeholt geht es von selbst zurück), On-Chain-Giveaways und einen Telegram-Bot.

## Entscheidung

1. **Verlinkung:** kaspalinks.com verlinkt BlockTug, z. B. mit einem Banner oder einem Bereich „Apps auf Kaspa“. Der Telegram-Bot verweist ebenfalls darauf.
2. **Claim-Link in der Duell-Einladung:** Wer einen Freund herausfordert, kann ihm optional über einen KaspaLinks-Claim-Link Startguthaben mitschicken (Standard: 10 KAS, also die feste Einzahlung nach ADR 0013). Der Freund holt die KAS auf seine eigene Wallet und zahlt dann ganz normal ein. Nicht abgeholte KAS gehen von selbst an den Absender zurück.
3. **Tipp-Link im Spiel:** „BlockTug unterstützen“ ist ein KaspaLinks-Payment-Link mit freiem Betrag. Im Spiel selbst gibt es keine Käufe.
4. **Keine Giveaways** in der ersten Version. Gewinne an Spielergebnisse zu koppeln wäre rechtlich heikel, weil Spielen Gebühren kostet.

## Folgen

- Die Einladungsseite braucht zwei klar getrennte Links: den **Einladungslink** (Duell) und optional den **Claim-Link** (Startguthaben). Sie dürfen in der UI nicht verwechselt werden.
- BlockTug baut Claim-Links nicht selbst nach, sondern öffnet den KaspaLinks-Flow (vorausgefüllt, wenn möglich).
- Wer das Startguthaben zuerst auf die eigene Wallet holt, hat einen Schritt mehr. Dafür bleibt die Regel mit der Rückgabe-Adresse (ADR 0004) einfach und sicher. Später ließe sich prüfen, ob man direkt in eine Sitzung einlösen kann.
