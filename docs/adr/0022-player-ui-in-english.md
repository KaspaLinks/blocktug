# 0022 – The player UI is in English; docs and commits stay German

- **Status:** Accepted; the part "docs and commits stay German" is superseded by ADR 0037
- **Date:** 2026-11-30

## Context

Until then all texts were German, including those in the game. The game, however, is meant to become known through Kaspa Links (ADR 0008, 0024). Kaspa Links is in English, so is the "What is Kaspa?" page, and the Kaspa community is international. A German game behind an English teaser would exclude most people.

Options weighed:

- **English only:** a one-off rework of all texts, simple maintenance afterwards.
- **English and German with a switch:** every text has to be maintained twice, and every change costs more.
- **Stay German:** no rework, but does not fit Kaspa Links.

## Decision

- Everything players see is in **English**: UI, notices, error messages the game shows, canvas texts, CSV export (columns, status, comma as separator, dot as decimal point), number and date format, `lang="en"`.
- Docs, glossary, ADRs, code comments and commit messages stay **German**. The glossary in `CONTEXT.md` lists the English UI label for every term. (Superseded by ADR 0037: everything is in English now.)
- No translation library. The texts live directly in the code, plurals through a small helper.

## Consequences

- New UI texts take the English label from the glossary so terms do not drift apart.
- Tests that check texts check the English ones.
- A German version later would mean moving the texts into a table after all. That is deliberately postponed.
