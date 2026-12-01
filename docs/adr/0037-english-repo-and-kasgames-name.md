# 0037 – The repository is in English and called KasGames

- **Status:** Accepted; supersedes the part "docs and commits stay German" of ADR 0022; updates ADR 0010 and 0024
- **Date:** 2026-12-01

## Context

The repository on GitHub was still called `KaspaLinks/blocktug`, while players only ever see KasGames (ADR 0024). Docs, glossary, ADRs, code comments and commit messages were German (ADR 0022), although the game, Kaspa Links and the Kaspa community are English-speaking. Anyone who wants to check the code of a game that holds their KAS for a session (ADR 0010) could hardly read the reasoning behind it.

## Decision

- **Everything in the repository is English:** README, `CONTEXT.md` with the glossary, all ADRs (including their file names), code comments, test names, the spike page and new commit messages.
- The glossary terms themselves are now English and match the code identifiers (pull, lane, session wallet, …). The table in `CONTEXT.md` lists term, code identifier and UI label side by side.
- **The project is called KasGames.** Public documentation uses the project name.
- The current release is published as a single English commit on top of the existing public history.
- **Internal identifiers stay** because stored sessions and keys depend on them: the `localStorage` prefix `blocktug-`, the IndexedDB database `blocktug` and the dev handles `window.__blocktug*`. Renaming them would cut players off from sessions whose payout is still pending (ADR 0005, 0014).

## Consequences

- New docs, comments and commits are written in English. Conversations with the maintainer can stay in any language.
- Links to old ADR file names no longer work; the numbers stay the same.
- The `BT1:` payloads of old transactions and the `blocktug-` storage keys remain as historical names and are explained where they appear.
