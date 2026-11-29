# 0012 – Jeder bestätigte Zug zählt, höchstens 300 pro Runde, mit 2 s Nachlauf

- **Status:** Angenommen, ersetzt ADR 0006
- **Datum:** 2026-11-29

## Kontext

ADR 0006 begrenzte die Wertung auf höchstens einen Zug pro DAA-Score. Die Messung auf Testnet-10 am 2026-11-29 (Spike, Test 5) hat diese Regel widerlegt:

- 100 Züge gesendet, 100 im Block, also echte 10 pro Sekunde.
- Nach ADR 0006 zählten davon nur **16**.
- Erstens bündeln Miner mehrere wartende Transaktionen in denselben Block, weil die Block-Vorlagen nicht für jeden Block neu gebaut werden. Zweitens teilen sich parallele Blöcke oft einen DAA-Score: In Test 1 kamen 321 Blöcke auf nur 231 verschiedene DAA-Scores.
- Die Zeit Senden → im Block lag bei 600 ms (p50) bzw. 1,26 s (p95). Züge aus der letzten Sekunde einer Runde landen also erst nach deren Ende.

Die alte Regel hat damit das Verhalten des Netzes bestraft, nicht den Spieler.

## Entscheidung

- **Jeder bestätigte Zug zählt** (ADR 0002 bleibt), egal wie viele im selben Block oder DAA-Score landen.
- **Höchstens 300 Züge pro Spieler und Runde.** Das entspricht im Schnitt 10 pro Sekunde und deckelt Skripte.
- **Fenster:** Es zählen Züge, deren Block einen DAA-Score in **[Start, Start + 300 + 20)** hat. Die zusätzlichen 20 DAA-Scores (etwa 2 s) sind **Nachlauf**: Bis dahin landen Züge, die kurz vor Schluss gesendet wurden.
- Der offizielle Client sendet nach Rundenende (Start + 300 laut seiner Sicht) keine Züge mehr und drosselt weiterhin auf 10 pro Sekunde.

## Folgen

- Ein veränderter Client kann im Nachlauf noch Züge nachschieben, höchstens aber bis zur Obergrenze von 300. Weil um nichts gespielt wird, nehmen wir das in Kauf.
- Das Seil zeigt bestätigte Züge sofort an. Nach Rundenende bewegt es sich im Nachlauf noch kurz weiter. Die UI kündigt das an („Letzte Züge kommen an …“).
- Die Wertung bleibt aus Chain-Daten nachrechenbar (ADR 0007): Session-Adresse, Start-DAA-Score und Block-DAA-Score jedes Zugs reichen.
- Messgrößen im Spike: „zählbar nach ADR 0012“ statt „eindeutige DAA-Scores“.
