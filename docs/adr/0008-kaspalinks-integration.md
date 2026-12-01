# 0008 – Promotion and integration through Kaspa Links

- **Status:** Accepted
- **Date:** 2026-11-29

## Context

The games are meant to become known through kaspalinks.com. Kaspa Links is non-custodial and offers payment links (tips, fixed amounts, fundraising goals), claim links and claim drops (send KAS by link; if nobody claims them they go back by themselves), on-chain giveaways and a Telegram bot.

## Decision

1. **Linking:** kaspalinks.com links to the games, e.g. with a banner or an "Apps on Kaspa" section. The Telegram bot points to them as well. Since ADR 0024: a teaser section on `kaspalinks.com/what-is-kaspa`, where the game is called KasGames.
2. **Claim link in the duel invite:** whoever challenges a friend can optionally send along starter funds through a Kaspa Links claim link (default: 10 KAS, i.e. the fixed deposit from ADR 0013). The friend claims the KAS to their own wallet and then deposits as usual. Unclaimed KAS go back to the sender by themselves.
3. **Tip link in the game:** "Support KasGames" is a Kaspa Links payment link with a free amount. There are no purchases in the game itself.
4. **No giveaways** in the first version. Tying prizes to game results would be legally tricky because playing costs fees.

## Consequences

- The invite page needs two clearly separated links: the **invite link** (duel) and optionally the **claim link** (starter funds). They must not be confused in the UI.
- The game does not rebuild claim links itself but opens the Kaspa Links flow (prefilled where possible).
- Claiming the starter funds to one's own wallet first is one more step. In return, the return address rule (ADR 0004) stays simple and safe. Later we could check whether claiming straight into a session is possible.
