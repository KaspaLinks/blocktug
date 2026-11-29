# 0007 – Statische Web-App + öffentliche Nodes, Mini-Backend nur für die Bestenliste

- **Status:** Angenommen
- **Datum:** 2026-11-29

## Kontext

Für das Spielen selbst braucht es keinen Server. Session-Wallet, Züge und Wertung laufen im Browser über eine Verbindung zu einem Kaspa-Node (ADR 0002, 0006). Eine globale Bestenliste muss aber länger halten als die Daten auf den Nodes, die nach etwa 30 Stunden gelöscht werden. Wir haben drei Wege verglichen: gar kein Server, ein Mini-Backend nur für die Bestenliste, oder ein eigener Node plus Backend.

## Entscheidung

- **Frontend:** eine statische Web-App (HTML/TS, z. B. mit Vite gebaut), die die kaspa-wasm-SDK nutzt.
- **Nodes:** öffentliche Nodes über den Resolver der SDK (Public Node Network). Einen eigenen Node gibt es vorerst nicht.
- **Backend:** ein kleiner Dienst (z. B. Cloudflare Worker + Datenbank) **nur für die Bestenliste**. Er hält nie Schlüssel oder Guthaben, und es fließt kein Geld über ihn.
- Ein Ergebnis wird direkt nach der Runde eingereicht: Session-Adresse, DAA-Fenster der Runde, Transaktions-IDs. Das Backend zählt die Züge selbst aus den Chain-Daten nach (Node oder Indexer wie api.kaspa.org), bevor es einen Eintrag speichert.

## Folgen

- Fällt das Backend aus, kann man trotzdem spielen. Nur die Bestenliste fehlt dann.
- Die Verbindung zu öffentlichen Nodes ist eine Abhängigkeit. Der Client braucht Wiederverbinden, Wechsel des Nodes und eine klare Anzeige, wenn keine Verbindung besteht.
- Öffentliche Nodes filtern unter Umständen Notifications. Ob sie Block-Benachrichtigungen schnell genug für das Spiel liefern, klärt ein technischer Spike zuerst auf Testnet-10.
- Das Nachrechnen schützt vor erfundenen Ergebnissen, nicht vor Autoklickern (siehe ADR 0006).
