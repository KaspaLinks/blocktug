# 0010 – Open Source von Anfang an

- **Status:** Angenommen (Lizenz MIT bestätigt am 2026-11-29)
- **Datum:** 2026-11-29

## Kontext

Für die Dauer einer Sitzung vertrauen Spieler ihre KAS einem Session-Wallet im Browser an. KaspaLinks ist bereits Open Source auf GitHub, und die Kaspa-Community erwartet bei Wallet-naher Software nachprüfbaren Code.

## Entscheidung

- Das Repository ist **von Anfang an öffentlich** auf GitHub: `KaspaLinks/blocktug`.
- **Lizenz: MIT.** Sie ist einfach, für einen Showcase passend und in der Kaspa-Welt üblich. Verworfen wurde AGPL-3.0: Sie würde Betreiber veränderter Versionen zur Offenlegung zwingen, schreckt aber auch Mitwirkende ab.
- Builds sind reproduzierbar, und der Commit-Hash der laufenden Version wird im Spiel angezeigt.

## Folgen

- Keine Geheimnisse im Frontend-Repo. API-Schlüssel des Bestenlisten-Backends liegen nur in der Deployment-Umgebung.
- Wer den Code kennt, kann den Client leichter verändern. Die Wertung ist deshalb nachrechenbar gestaltet (ADR 0006, 0007), statt sich auf einen geheimen Client zu verlassen.
- Sicherheitsrelevante Teile (Schlüsselverwaltung, Auszahlung) bekommen Tests und eine eigene `SECURITY.md` mit Meldeweg.
