# 0013 – Feste Einzahlung von 10 KAS, aufgeteilt in 9 Spuren

- **Status:** Angenommen, ändert die Beträge aus ADR 0005 (Höchstbetrag bleibt 10 KAS)
- **Datum:** 2026-11-29

## Kontext

Ein Kind-Zug kann frühestens in den Block nach seinem Elternteil. Für 10 Züge pro Sekunde laufen die Züge deshalb parallel über mehrere UTXOs (Spuren). Wegen der Storage Mass nach KIP-9 bestimmt der eingezahlte Betrag, wie viele Spuren eine einzige Aufteil-Transaktion erzeugen kann: aus 2 KAS höchstens 4, aus 10 KAS höchstens 9.

Messung auf Testnet-10 am 2026-11-29 (Spike v0.1.1, Mac/Safari, jeweils 10 s Burst mit 10 Zügen pro Sekunde):

| Spuren × Kettentiefe | im Block pro s | Senden → Block p50 / p95 | erst im Nachlauf |
|---|---|---|---|
| 4 × 2 | 6,9 | 0,78 / 1,86 s | 0 |
| 4 × 3 | 7,9 | 1,29 / 1,78 s | 0 |
| 9 × 2 | 9,6 | 1,02 / 1,80 s | 12 |
| 9 × 3 | 10,0 | 1,08 / 1,73 s | 4 |

Mit der bisherigen Regel „2 bis 10 KAS“ (CONTEXT, Frage 10 der Grilling-Session) wäre ein Spieler mit größerer Einzahlung im Duell schneller. Das ist unfair.

## Entscheidung

- **Jeder Spieler zahlt genau 10 KAS ein.** Weniger startet keine Sitzung, Überschuss geht sofort an die Rückgabe-Adresse zurück (ADR 0005).
- Das Session-Wallet teilt die Einzahlung in **eine Transaktion mit 9 gleich großen Spuren** auf.
- Jede Spur ist eine Kette mit **Kettentiefe 3**: Pro Spur dürfen höchstens 3 Züge unterwegs sein, die noch nicht im Block stecken.
- Mehr Spuren gibt es nicht, auch nicht bei Überschuss. So hat jeder Spieler dieselbe Höchstgeschwindigkeit.

## Folgen

- Kosten einer Sitzung (bei Mindest-Feerate): Aufteilen ≈ 0,08 KAS, volle Runde mit 300 Zügen ≈ 0,49 KAS, Auszahlung mit 9 Inputs ≈ 0,01 KAS. Der Rest der 10 KAS geht zurück.
- 10 KAS sind eine höhere Hürde als 2 KAS. Für die Zielgruppe (Kaspa-Community, siehe CONTEXT.md, „Rahmen“) ist das vertretbar. Das Startguthaben per Claim-Link in der Duell-Einladung (ADR 0008) beträgt entsprechend 10 KAS.
- Die Messung stammt von Testnet-10 mit 0,8 bis 1,3 s bis zum Block. Auf Mainnet ist die Zeit zu prüfen. Ist sie dort deutlich kürzer, reichen vielleicht weniger Spuren. Diese Entscheidung kann dann mit einer kleineren festen Einzahlung neu getroffen werden.
- Bis zu 12 % der Züge eines Bursts landeten erst im Nachlauf. Die 2 s aus ADR 0012 reichen (danach ging keiner verloren).
