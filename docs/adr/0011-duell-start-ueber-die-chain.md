# 0011 – Duelle werden über die Chain gestartet, ohne Server

- **Status:** Vorgeschlagen
- **Datum:** 2026-11-29

## Kontext

Duelle kommen über einen Einladungslink zustande (siehe Glossar). Beide Clients müssen erfahren, welche Session-Adresse der Gegner hat und wann die Runde beginnt. Laut ADR 0007 gibt es nur ein Backend für die Bestenliste, keinen Spielserver.

## Entscheidung (Vorschlag)

1. Der Herausforderer erzeugt eine zufällige **Duell-ID**. Der Einladungslink enthält sie: `blocktug.kaspalinks.com/#duell-<id>`.
2. Sobald beide Session-Wallets eingezahlt haben, sendet jeder Client eine **Bereit-Transaktion** an sich selbst. Ihr Payload ist `BT1:ready:<duell-id>`.
3. Jeder Client beobachtet neue Blöcke und sucht diesen Payload. Aus den Inputs der gefundenen Transaktion kennt er die Session-Adresse des Gegners.
4. Die Runde beginnt beim **DAA-Score des Blocks mit der zweiten Bereit-Transaktion + 50** (etwa 5 Sekunden Countdown) und läuft 300 DAA-Scores lang.
5. Züge sind Self-Transfers des Session-Wallets. Optional tragen sie den Payload `BT1:z:<duell-id>`, damit man sie im Explorer erkennt.

## Folgen

- Beide Clients berechnen Start, Ende und Wertung aus denselben Chain-Daten und kommen deshalb zum selben Ergebnis.
- Die Duell-ID steht im Klartext auf der Chain. Wer sie kennt, kann zuschauen, aber nicht mitspielen: Es zählen nur die beiden ersten Bereit-Adressen.
- Hängt an der Frage, ob öffentliche Nodes Block-Benachrichtigungen samt Payloads schnell genug liefern (Spike in CONTEXT.md).
- Ein Payload erhöht die Mass einer Transaktion leicht. Die Kosten werden auf Testnet-10 gemessen.
