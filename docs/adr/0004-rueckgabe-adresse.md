# 0004 – Restguthaben geht an eine vorher angegebene Rückgabe-Adresse

- **Status:** Angenommen
- **Datum:** 2026-11-29

## Kontext

Nach einer Sitzung liegt Restguthaben im Session-Wallet. Bei Einzahlungen per QR (ADR 0003) kann die Absenderadresse einer Börse oder einer Wallet mit wechselnden Adressen gehören. Eine Rückzahlung dorthin kann verloren gehen. KasLand hatte genau dieses Problem und hat davor ausdrücklich gewarnt.

## Entscheidung

- Vor der Einzahlung gibt der Spieler eine **Rückgabe-Adresse** an (`kaspa:`-Adresse). Bei KasWare wird sie automatisch mit der verbundenen Adresse ausgefüllt.
- Am Ende einer Sitzung zahlt das Spiel das gesamte Restguthaben abzüglich Gebühr **automatisch** an die Rückgabe-Adresse aus.
- Das Spiel prüft die Adresse auf gültiges Format und richtiges Netz (Mainnet vs. Testnet), bevor es die Einzahlungsadresse überhaupt anzeigt.

## Folgen

- Die UI muss klar sagen: „Nicht von einer Börse aus zurückzahlen lassen. Gib deine eigene Wallet-Adresse an.“
- Die Auszahlung ist eine Transaktion mit einem Output an die Rückgabe-Adresse. Sie muss auch bei vielen kleinen UTXOs funktionieren (Zusammenführen, Mass-Grenzen beachten).
- Was passiert, wenn die Sitzung abbricht (Tab zu, Handy gesperrt, Absturz), wird eigens entschieden.
