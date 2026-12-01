# Security

KasGames keeps a session wallet key in your browser while you play (ADR 0005) and pays the remaining balance back to your return address at the end (ADR 0004). Bugs in that path can cost real KAS, so we take reports seriously.

## Reporting a vulnerability

Please do **not** open a public issue for security problems. Report them privately through the contact page of Kaspa Links: <https://kaspalinks.com/contact>. Include what you found, how to reproduce it and which version you saw (the commit is shown at the bottom of the game).

We will confirm that we received your report, keep you posted while we fix it, and credit you if you want.

## Scope

Most relevant are:

- the session wallet: key storage (`app/src/wallet/keyStore.ts`), signing and splitting (`app/src/wallet/sessionWallet.ts`)
- the payout and the automatic payout after a reload (`app/src/game/game.ts`)
- anything that could send funds anywhere other than the player's return address
- the Content Security Policy and script loading (`app/vite.config.ts`)

Out of scope: results on the leaderboard in your own browser (they are not verified yet, ADR 0007) and auto-clickers within the limit of 10 transactions per second (ADR 0006, 0012).

## Good to know

- KasGames never holds your funds on a server. Only the session wallet in your browser holds them during a session, and it only ever pays to your return address.
- Never put more than the fixed deposit on a session wallet.
