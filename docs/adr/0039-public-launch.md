# 0039 – Public launch: no password, entry points on Kaspa Links, a share card

- **Status:** Accepted; ends the preview access of ADR 0032
- **Date:** 2026-12-01

## Context

Since ADR 0032 the game ran at `kasgames.kaspalinks.com` behind the operator password, and the teaser on `kaspalinks.com/what-is-kaspa` only showed in browsers that opted in. The maintainer found the game too hidden and asked how to promote it through Kaspa Links.

Measured reach is the real constraint: Kaspa Links itself has only a handful of real visitors per day. Entry points on Kaspa Links alone will therefore bring few players; results that players share can reach more people.

Options weighed:

- **Teaser on /what-is-kaspa only:** cheapest, but newcomers to that page rarely have their own wallet and 10 KAS.
- **Entry points across Kaspa Links:** a "Games" link in the top bar, a tile on the home page and a hint after a paid payment or claimed claim link, where people have just seen Kaspa confirm in under a second.
- **A share card in the game:** an image and a short text after every round that players can post.

## Decision

- The password goes away: `kasgames.kaspalinks.com` is public. The security headers and the Content Security Policy stay.
- Kaspa Links shows the teaser on /what-is-kaspa to everyone and adds the entry points above (implemented in the Kaspa Links repository).
- After a round the result offers **Share result** (the share sheet with image and text where the browser can share files, otherwise **Download result image**) and **Post on X** (a prefilled post with the link). The image is drawn in the browser (1200 × 630); nothing is uploaded. Text and image never call testnet or demo transactions real.
- The page has a link preview (`og.png`, rendered by `app/scripts/og-image.swift`) and a short visible risk note on the home page: experimental, exactly 10 KAS from your own wallet, the rest comes back.
- `SECURITY.md` names the private reporting channel (ADR 0010).

## Consequences

- Real players arrive on mainnet. The open items in `CONTEXT.md` (phone performance, rejection rate on real nodes) now matter more; measurements from real sessions go there.
- The leaderboard is still per browser (ADR 0007). Shared scores are self-reported images; the transactions behind them can be checked in the explorer via the session wallet.
- Prizes for scores stay excluded (ADR 0008).
