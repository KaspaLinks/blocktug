# 0002 – Ein Zug zählt, sobald er in einem Block steckt

- **Status:** Angenommen
- **Datum:** 2026-11-29

## Kontext

Das Spiel muss festlegen, ab wann ein Zug als bestätigt gilt. Es gibt drei mögliche Zeitpunkte:

1. **Gesendet:** Die Transaktion wurde an einen Node übergeben. Das geht sofort, beweist aber nichts.
2. **Im Block:** Die Transaktion steckt in einem Block im BlockDAG. Bei 10 BPS kommt etwa alle 100 ms ein Block.
3. **Akzeptiert:** Der Block wurde in die Hauptkette (Virtual Selected Parent Chain) aufgenommen. Das ist etwas später, dafür belastbarer.

BlockTug soll die Geschwindigkeit sichtbar machen, ohne zu schummeln.

## Entscheidung

Ein Zug zählt, **sobald die Transaktion in einem Block steckt** (Variante 2). Das Spiel weist das über eine Node-Subscription nach, nicht über das Signal „Transaktion gesendet“.

## Folgen

- Der Client braucht eine Live-Verbindung zu einem Kaspa-Node (wRPC/WebSocket), um Blöcke oder UTXO-Änderungen zu abonnieren.
- Kommt ein Zug im Block an, wird aber später nicht akzeptiert (Konflikt, sehr selten), zählt er trotzdem. Weil um nichts gespielt wird, nehmen wir das in Kauf.
- Für die Anzeige messen wir die Zeit vom Senden bis zum Block und zeigen sie im Spiel an. Das ist das eigentliche Schaufenster-Feature.
