# 0024 – Umbrella name KasGames, teaser on kaspalinks.com/what-is-kaspa

- **Status:** Accepted; changes the subdomain from ADR 0009 and extends ADR 0008; the internal-names part is updated by ADR 0034 and 0037
- **Date:** 2026-11-30

## Context

Next to Tug of War there is now the Shooting Gallery (ADR 0020). "BlockTug" only fits Tug of War. The maintainer wants to show the whole thing on Kaspa Links later, in the section that explains Kaspa: `kaspalinks.com/what-is-kaspa`. That page is in English, aimed at newcomers, and already shows a BlockDAG visualizer.

On the name: "BlockGames" is taken by a crypto project with its own token. A web search on 2026-11-30 found no project called "KasGames". "Kasplay" (arcade games on Kaspa) sounds similar. This was not a trademark or domain check.

Options weighed for the integration:

- **Teaser plus subdomain:** the session wallet's key stays in its own origin.
- **iframe on the page:** storage stays separate, but it is cramped on phones.
- **Directly in the Kaspa Links app:** a bug in the game could hit Kaspa Links and vice versa.

## Decision

- Umbrella name for players: **KasGames**. In the UI the games are called **Tug of War** and **Shooting Gallery**.
- Internally everything stays as it was: repo and folder `blocktug`, code identifiers, payload prefix `BT1:`, storage prefix `blocktug-` and IndexedDB `blocktug`. That way no sessions or personal bests get lost, and payloads on the chain stay uniform. (Since ADR 0034 the payload prefix is `kasgames:`; since ADR 0037 the repo is called `kasgames`.)
- A teaser section with a button will later come to `kaspalinks.com/what-is-kaspa`. Playing happens on its own subdomain, planned as `kasgames.kaspalinks.com` instead of `blocktug.kaspalinks.com`. Everything else from ADR 0009 still applies: own origin, no shared cookies, own CSP.
- The teaser is only built once the subdomain is live.

## Consequences

- The start page presents KasGames as a separate open-source project from the Kaspa Links family (ADR 0009).
- The "What is Kaspa?" page is aimed at newcomers, but the game needs an own wallet and 10 KAS. The teaser has to say so honestly and point to "How do I get a Kaspa wallet?".
- Renaming the repo is possible but not necessary; GitHub redirects old links. (Done with ADR 0037.)
