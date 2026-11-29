# 0003 – Einzahlung per QR/Adresse, dazu ein KasWare-Knopf

- **Status:** Angenommen
- **Datum:** 2026-11-29

## Kontext

Vor dem Spielen muss KAS auf das Session-Wallet. Viele aus der Community spielen am Handy und nutzen Wallets ohne Browser-API (z. B. Kaspium, Tangem) oder senden direkt von einer Börse. KasWare (`window.kasware`) gibt es als Browser-Erweiterung. Auch einige Mobile-Wallets mit In-App-Browser stellen diese API bereit (z. B. Kasanova).

## Entscheidung

- Jede Sitzung zeigt die Adresse des Session-Wallets als **QR-Code und Text**. Einzahlen kann man von jeder Wallet.
- Ist ein KasWare-kompatibler Provider vorhanden, gibt es zusätzlich einen **„Mit KasWare einzahlen“-Knopf** (`sendKaspa`), also nur ein einziges Wallet-Popup pro Sitzung.
- Ob die Einzahlung angekommen ist, erkennt der Client über eine UTXO-Subscription auf die Adresse des Session-Wallets, nicht über eine Rückmeldung der Wallet.

## Folgen

- Bei QR-Einzahlungen kennt das Spiel die Absenderadresse nicht verlässlich. Bei Börsen gehört sie der Börse. Wohin das Restguthaben am Ende geht, muss deshalb eigens entschieden werden.
- Es braucht einen Mindestbetrag für die Einzahlung, der alle Züge einer Sitzung samt Gebühren deckt (wird mit dem Kostenmodell festgelegt).
- KasWare ist kein Muss. Das Spiel funktioniert ohne jede Erweiterung.
