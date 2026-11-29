# Architecture Decision Records – BlockTug

Jede Entscheidung steht in einer eigenen Datei. Hier die Kurzfassung:

| Nr. | Entscheidung | Status |
|---|---|---|
| [0001](0001-mainnet-launch.md) | Öffentlicher Start auf Mainnet, Entwicklung auf Testnet-10 | Angenommen |
| [0002](0002-zug-zaehlt-ab-block.md) | Ein Zug zählt, sobald er in einem Block steckt | Angenommen |
| [0003](0003-einzahlung-qr-und-kasware.md) | Einzahlung per QR/Adresse von jeder Wallet, dazu ein KasWare-Knopf | Angenommen |
| [0004](0004-rueckgabe-adresse.md) | Restguthaben geht automatisch an eine vorher angegebene Rückgabe-Adresse | Angenommen |
| [0005](0005-schluessel-im-browser.md) | Schlüssel im Browser, Auto-Auszahlung beim nächsten Öffnen, 10 KAS Höchstbetrag | Angenommen |
| [0006](0006-zug-limit-10-pro-sekunde.md) | Max. 10 Züge/s, durchgesetzt bei der Wertung (1 Zug pro DAA-Score) | Ersetzt durch 0012 |
| [0007](0007-architektur-statisch-plus-bestenliste.md) | Statische Web-App + öffentliche Nodes, Mini-Backend nur für die Bestenliste | Angenommen |
| [0008](0008-kaspalinks-integration.md) | KaspaLinks: Verlinkung, Claim-Link in Duell-Einladung, Tipp-Link, keine Giveaways | Angenommen |
| [0009](0009-domain-subdomain-kaspalinks.md) | Läuft unter blocktug.kaspalinks.com | Angenommen |
| [0010](0010-open-source.md) | Open Source von Anfang an (KaspaLinks/blocktug), Lizenz MIT | Angenommen |
| [0011](0011-duell-start-ueber-die-chain.md) | Duell-Start und Gegnererkennung über Bereit-Transaktionen auf der Chain | Vorgeschlagen |
| [0012](0012-zaehlregel-alle-zuege-max-300.md) | Jeder bestätigte Zug zählt, max. 300 pro Runde, 2 s Nachlauf | Angenommen |
| [0013](0013-feste-einzahlung-10-kas-9-spuren.md) | Feste Einzahlung 10 KAS für alle, 9 Spuren, Kettentiefe 3 | Angenommen |
