# 0006 – Höchstens 10 Züge pro Sekunde, durchgesetzt bei der Wertung

- **Status:** Ersetzt durch [ADR 0012](0012-zaehlregel-alle-zuege-max-300.md) am 2026-11-29. Die Messung hat gezeigt, dass „ein Zug pro DAA-Score“ gebündelte Blöcke bestraft.
- **Datum:** 2026-11-29

## Kontext

Ohne Limit gewinnt im Duell, wer ein Skript benutzt, und die Kosten pro Runde lassen sich nicht planen. Ein Limit nur im Client hilft nicht, denn ein veränderter Client kann beliebig viele Transaktionen senden. Wir haben 5/s (Tipptempo), 10/s (ein Zug pro Block) und kein Limit verglichen.

## Entscheidung

- Das Limit liegt bei **10 Zügen pro Sekunde und Spieler**. Das entspricht der Blockrate von Kaspa.
- Durchgesetzt wird es **in der Wertung, nicht nur im Client**: Pro Spieler zählt **höchstens ein Zug pro DAA-Score**. Eine Runde umfasst 300 DAA-Scores, also zählen höchstens 300 Züge pro Spieler und Runde.
- Zusätzlich drosselt der offizielle Client auf 10 Züge pro Sekunde, damit niemand Gebühren für Züge zahlt, die nicht zählen.

## Folgen

- Pro Spieler und Runde fallen höchstens etwa 300 Transaktionen an. Grob geschätzt sind das bei der Mindestgebühr seit Toccata (100 Sompi/Gramm) rund 0,6 KAS. Der genaue Wert wird auf Testnet-10 gemessen und im Spiel angezeigt.
- Autoklicker bringen einen Vorteil bis zum Limit. Das nehmen wir in Kauf, weil um nichts gespielt wird.
- Jeder Client kann die Wertung aus den Chain-Daten selbst nachrechnen. Einen Schiedsrichter-Server braucht es dafür nicht.
