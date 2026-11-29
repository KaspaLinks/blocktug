# BlockTug – Kontext & Glossar

BlockTug ist ein Tauzieh-Spiel auf Kaspa. Jeder Zug ist eine echte Kaspa-Transaktion.
Es soll zeigen, wie schnell Kaspa ist (10 Blöcke pro Sekunde), und wird über kaspalinks.com beworben.

Dieses Dokument ist die gemeinsame Sprache des Projekts. Code, UI-Texte und Docs verwenden die Begriffe genau so.
Entscheidungen stehen als ADRs in `docs/adr/`.

## Rahmen

- **Zielgruppe der ersten Version:** die Kaspa-Community, also Leute mit eigener Wallet und eigenen KAS. Onboarding für Krypto-Neulinge kommt später.

## Spielregeln

- Eine **Runde** dauert **30 Sekunden**. Damit beide Spieler dieselbe Uhr haben, wird sie über die Chain gemessen: Eine Runde beginnt bei einem bestimmten DAA-Score und umfasst die nächsten 300 DAA-Scores (10 BPS × 30 s). Danach folgen 20 DAA-Scores **Nachlauf** (etwa 2 s), in denen noch unterwegs befindliche Züge ankommen (ADR 0012).
- **Sprint:** Gewertet wird die Zahl der bestätigten Züge in der Runde.
- **Duell:** Wer am Ende der Runde mehr bestätigte Züge hat, gewinnt. Das Seil zeigt live die Differenz. Bei Gleichstand endet das Duell unentschieden.
- **Zug-Limit:** Jeder bestätigte Zug zählt, auch mehrere im selben Block. Pro Spieler und Runde zählen höchstens **300** Züge (ADR 0012, ersetzt ADR 0006). Der Client sendet höchstens 10 pro Sekunde.
- **Beträge:** Jeder Spieler zahlt **genau 10 KAS** ein. Daraus werden 9 Spuren, sodass alle dieselbe Höchstgeschwindigkeit haben. Überschuss wird sofort an die Rückgabe-Adresse zurückgezahlt (ADR 0013, vorher 2–10 KAS).

## Glossar

| Begriff | Bedeutung | Nicht verwenden |
|---|---|---|
| **Zug** | Eine Transaktion, die ein Spieler während einer Runde sendet. Ein Zug zählt erst, wenn er bestätigt ist (siehe *Bestätigt*). | Klick, Tap, Schuss |
| **Runde** | Ein zeitlich begrenzter Spielabschnitt, in dem Züge gezählt werden. | Level, Match (für eine einzelne Runde) |
| **Sprint** | Solo-Modus: ein Spieler, eine Runde gegen die Uhr. Gewertet wird die Zahl der bestätigten Züge. | Solo-Match, Training |
| **Duell** | 1-gegen-1-Modus: Zwei Spieler ziehen gleichzeitig am Seil. Kommt über einen Einladungslink zustande, nicht über Matchmaking. | Match, PvP, Battle |
| **Einladungslink** | Link, mit dem ein Spieler einen bestimmten Gegner in ein Duell holt. | Invite, Lobby-Link |
| **Startguthaben** | KAS, die ein Herausforderer einem Freund optional über einen KaspaLinks-Claim-Link mitschickt, damit er einzahlen kann (ADR 0008). | Bonus, Airdrop, Gratis-KAS |
| **Seil** | Anzeige des Spielstands im Duell: Jeder bestätigte Zug verschiebt das Seil zur Seite des Spielers. | Balken, Score-Bar |
| **Session-Wallet** | Ein Wegwerf-Schlüssel, der nur im Browser lebt und nur für eine Spielsitzung existiert. Er sendet die Züge ohne Wallet-Popup. | Burner, Spiel-Wallet, Hot Wallet |
| **Einzahlung** | Die einmalige Überweisung von genau 10 KAS vom Wallet des Spielers auf das Session-Wallet zu Beginn (ADR 0013). | Deposit, Einsatz |
| **Spur** | Eines der 9 UTXOs, in die das Session-Wallet die Einzahlung aufteilt. Jede Spur ist eine Kette von Zügen, mit höchstens 3 gleichzeitig unterwegs (Kettentiefe). | Lane, Kanal, Slot |
| **Kettentiefe** | Wie viele Züge einer Spur gleichzeitig gesendet, aber noch nicht im Block sein dürfen. Festgelegt auf 3. | Pipeline, Queue |
| **Sitzung** | Alles von der Einzahlung bis zur Auszahlung: Eine Sitzung kann mehrere Sprints und Duelle umfassen. | Session (im UI-Text), Login |
| **Rückgabe-Adresse** | Die eigene `kaspa:`-Adresse des Spielers, an die das Restguthaben am Ende einer Sitzung geht. Wird vor der Einzahlung angegeben. | Absenderadresse, Payout-Adresse |
| **Auszahlung** | Die Transaktion am Ende einer Sitzung, die das gesamte Restguthaben an die Rückgabe-Adresse schickt. | Sweep, Withdraw, Rückzahlung |
| **Bestenliste** | Globale Rangliste der besten Sprint-Ergebnisse. Jeder Eintrag wird vor dem Speichern gegen die Chain geprüft (ADR 0007). | Leaderboard, Highscore-Tabelle |
| **DAA-Score** | Der fortlaufende Zähler der Kaspa-Blöcke (etwa 10 pro Sekunde). BlockTug misst damit Rundenstart, Rundenende und Nachlauf, statt Uhren der Geräte zu verwenden. Parallele Blöcke können denselben DAA-Score haben. | Blockhöhe, Timestamp |
| **Nachlauf** | Die 20 DAA-Scores (etwa 2 s) nach Rundenende, in denen noch unterwegs befindliche Züge gezählt werden (ADR 0012). | Overtime, Verlängerung |
| **Duell-ID** | Zufällige Kennung eines Duells. Steckt im Einladungslink und im Payload der Bereit-Transaktionen (ADR 0011). | Match-ID, Room |
| **Bestätigt** | Ein Zug ist bestätigt, sobald seine Transaktion in einem Block im BlockDAG steckt (siehe ADR 0002). | angekommen, durch, final |
| **Blockzeit** | Gemessene Zeit von *gesendet* bis *bestätigt* für einen einzelnen Zug. Wird im Spiel angezeigt. | Latenz, Ping |

## Offene technische Fragen (Spikes auf Testnet-10)

Bevor die UI entsteht, prüfen wir diese Annahmen. Jede kann eine Entscheidung kippen.

1. **Notifications:** Liefern öffentliche Nodes Block-Benachrichtigungen (samt Transaktionen und Payloads) schnell und vollständig genug, um Züge im Block (ADR 0002) und Bereit-Transaktionen (ADR 0011) zu erkennen?
2. **Zugfolge:** Kann ein Session-Wallet 10 Transaktionen pro Sekunde senden? Variante A: verkettete Transaktionen, die jeweils den unbestätigten Output der vorigen ausgeben. Variante B: die Einzahlung vorab in mehrere UTXOs aufteilen. Bei B die Storage Mass nach KIP-9 beachten.
3. **Kosten:** Wie hoch ist die tatsächliche Gebühr pro Zug (1 Input, 1 Output, optional Payload) bei 100 Sompi/Gramm seit Toccata? Daraus folgen der Mindestbetrag und die Kostenanzeige.
4. **Leistung am Handy:** Schafft kaspa-wasm auf einem Mittelklasse-Handy 10 Signaturen pro Sekunde, ohne dass die UI ruckelt (ggf. Web Worker)?
5. **Uhr:** Wie gleichmäßig entsprechen 300 DAA-Scores etwa 30 Sekunden? Die Anzeige zeigt einen Countdown in Sekunden, die Wertung nutzt DAA-Scores.
6. **KaspaLinks:** Lässt sich der Claim-Link-Flow per URL vorausfüllen (Betrag, Titel), damit die Duell-Einladung ihn direkt öffnen kann?

Die Testseite für 1–5 liegt in `spike/`.

### Stand nach Code-Lektüre (rusty-kaspa v2.1.0, WASM-SDK v2.1.0), noch nicht im Netz gemessen

- **Kosten (Frage 3):** Ein Zug (1 Input, 1 Output, Payload `BT1:z:…`) hat **1.646 Gramm** Mass. Bei der Mindest-Feerate von 100 Sompi/Gramm kostet er **0,00165 KAS**. Eine volle Runde mit 300 Zügen kostet damit **≈ 0,49 KAS**. Die Mindest-Feerate ist in Node und SDK fest eingebaut. Bei Last kann die Priority-Feerate höher liegen.
- **Zugfolge (Frage 2):** Der Mempool nimmt verkettete Transaktionen an. In eine Block-Vorlage kommen aber nur Transaktionen, deren Eltern nicht mehr im Mempool sind. Ein Kind kann also frühestens in den Block nach seinem Elternteil. Eine einzelne Kette schafft deshalb höchstens etwa einen Zug pro Block. Wie nah man daran kommt, hängt davon ab, wie schnell Miner neue Vorlagen bauen. Das misst Test 4.
- **Aufteilen kostet wegen KIP-9:** Jeder Output kostet 10¹² / Betrag (in Sompi) Gramm Storage Mass, das Maximum liegt bei 100.000 Gramm. Aus 2 KAS werden höchstens **4 Spuren** (Gebühr ≈ 0,075 KAS), aus 10 KAS höchstens **9 Spuren** (≈ 0,08 KAS). Ein Zug selbst (1:1) hat praktisch keine Storage Mass.
- **Notifications (Frage 1):** Der Node hängt an Block-Benachrichtigungen die Verbose Data mit allen Transaktions-IDs an. Ob öffentliche Nodes das vollständig durchreichen, misst Test 1.
- **SDK-Größe:** Das WASM-Modul wiegt 11,4 MB, gzip 4,5 MB. Für die echte App am Handy ist das ein Ladezeit-Thema.
- **Testnet:** In v2.1.0 ist Testnet-10 das einzige unterstützte Testnet (es hat Toccata bekommen).

### Erste Messung (2026-11-29, Mac, Desktop-App-Browser, öffentliche Nodes über den Resolver)

| | Testnet-10 (30 s) | Mainnet (20 s, nur lesend) |
|---|---|---|
| Blöcke pro Sekunde (empfangen) | 5,2 | 9,55 |
| DAA-Score pro Sekunde | 5,2 (je Sekunde 2 bis 11) | 9,35 |
| Blöcke mit Transaktions-IDs | 100 % | 100 % |
| Feerate (Priorität / normal / niedrig) | – | 100 / 100 / 100 Sompi/g |
| Ø Transaktionen pro Block | – | 1,2 (fast nur Coinbase) |

Folgerungen:

- **Frage 1 beantwortet:** Öffentliche Nodes liefern alle Blöcke samt Transaktions-IDs. Payloads anderer Nutzer kamen ebenfalls an. Erkennung per Block-Benachrichtigung funktioniert.
- **Testnet-10 läuft derzeit nur mit etwa der halben Blockrate** und schwankt stark. Eine Runde mit 300 DAA-Scores dauert dort fast eine Minute, und das Zug-Limit liegt effektiv bei etwa 5 pro Sekunde. Auf Mainnet sind 300 DAA-Scores etwa 32 s. Testnet-Ergebnisse zum Durchsatz deshalb immer an der gemessenen Blockrate messen, nicht an 10/s.
- **Gebühren:** Mainnet liegt aktuell in allen Stufen bei der Mindest-Feerate, ein Zug kostet also die berechneten 0,00165 KAS.
- **Die Verzögerung „Block-Zeitstempel → hier“ taugt nicht als Latenz-Maß**, weil der Zeitstempel vom Miner kommt und Uhrabweichungen enthält (Mainnet p50 1,2 s, Testnet 0,23 s). Maßgeblich ist die Zeit Senden → im Block aus Test 3 bis 5.
### Volle Messung (2026-11-29, Mac, Safari 26, Testnet-10)

| Messgröße | Wert |
|---|---|
| Blöcke pro Sekunde / DAA pro Sekunde | 10,15 / 10,15 (je Sekunde 6 bis 16); 321 Blöcke auf 231 DAA-Scores |
| Signieren pro Zug | 0,36 ms im Mittel, p95 1 ms |
| Gebühr pro Zug | 164.600 Sompi = 0,00165 KAS (alle Feerate-Stufen bei 100) |
| Einzelner Zug: Senden → im Block → angenommen | 25 ms → 521 ms → 522 ms |
| Kette aus 10 Zügen | alle im Block nach 2,56 s, also **3,9 Züge/s**; Abstand der Glieder p50 169 ms, max 848 ms |
| Burst 10 s, 40 Spuren, Kettentiefe 3 | 100 gesendet, 100 im Block, **10/s**; Senden → Block p50 600 ms, p95 1,26 s |
| Davon zählbar nach ADR 0006 | nur 16, Regel verworfen, siehe ADR 0012 |
| Auszahlung, 40 Inputs | Mass 47.866 g, Gebühr 0,045 KAS, im Block nach 1,0 s |

Folgerungen:

- **Frage 2:** Eine einzelne Kette schafft etwa 4 Züge pro Sekunde. Mit mehreren Spuren sind 10 pro Sekunde erreichbar. Offen ist, ob die **4 Spuren** reichen, die eine Einzahlung von 2 KAS erlaubt. Der Burst lief mit 40 Spuren, weil der Faucet 10.000 tKAS geliefert hat. Nächster Lauf: Spike v0.1.1 mit 4 bzw. 9 Spuren.
- **Frage 4:** Am Mac kein Thema. Der Lauf am Handy fehlt noch.
- **Frage 5:** 300 DAA-Scores entsprachen 29,6 s. Die Blockrate von Testnet-10 schwankt aber von Stunde zu Stunde (vorher 5,2/s).
- Miner bündeln Transaktionen: Vom Senden bis zum Block vergehen etwa 0,6 s, und mehrere Züge landen im selben Block. Das Seil bewegt sich also eher in kleinen Sprüngen als gleichmäßig. Die Animation sollte das glätten.

### Spuren-Messung (2026-11-29, Spike v0.1.1, Mac/Safari, Testnet-10)

| Spuren × Kettentiefe | im Block pro s | Senden → Block p50 / p95 | erst im Nachlauf | max. Züge in einem DAA-Score |
|---|---|---|---|---|
| 4 × 2 | 6,9 | 0,78 / 1,86 s | 0 | 4 |
| 4 × 3 | 7,9 | 1,29 / 1,78 s | 0 | 4 |
| 9 × 2 | 9,6 | 1,02 / 1,80 s | 12 | 9 |
| 9 × 3 | 10,0 | 1,08 / 1,73 s | 4 | 9 |

Dazu: einzelner Zug 1,0 s bis zum Block, Kette aus 10 Zügen 2,7/s. Alle Züge kamen an, keiner fiel aus dem Nachlauf.

- **Frage 2 beantwortet:** 10 Züge pro Sekunde brauchen etwa 9 Spuren mit Kettentiefe 3. Daraus folgt ADR 0013 (feste Einzahlung 10 KAS).
- Die Zeit Senden → Block schwankt auf Testnet-10 zwischen den Läufen (0,5 bis 1,3 s p50). **Noch offen:** dieselbe Messung auf Mainnet mit echten KAS (Kosten pro 10-s-Burst ≈ 0,17 KAS plus Aufteilen).
- **Frage 4 weiter offen:** Alle Läufe bisher am Mac. Ein Lauf am Handy fehlt.
