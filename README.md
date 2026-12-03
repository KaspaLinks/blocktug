# KasGames

Play **Tug of War**, **Shooting Gallery**, **Reflex**, and **Block Hunt** on [KasGames](https://kasgames.kaspalinks.com/). Every valid move sends a Kaspa Mainnet transaction. At the end of a round, you can see your result, global rank, and the transactions the network accepted.

## Play

Choose a nickname and a Kaspa return address, then deposit 10 KAS into a temporary session wallet. The app splits the deposit into lanes so it can submit moves in parallel. Each move costs a network fee. Select **End and pay out** to return the remaining balance to your wallet.

Session key material stays encrypted in the browser between visits. Reopen KasGames in the same browser to resume your session.

- [Global leaderboards](https://kasgames.kaspalinks.com/leaderboards/) show a separate ranking for each game.
- Community activity includes reported rounds, verified transactions, and miner fees. It is visible on the home page and in the game picker during a funded session.
- [App setup](app/README.md) covers the local demo, development, and production builds.
- [Game rules and glossary](CONTEXT.md) and [architecture decisions](docs/adr/README.md) document how the games work.
- [Gift round covenant](covenant/README.md) describes the SilverScript contract.

KasGames is an independent open-source project from the Kaspa Links family. [Kaspa Links](https://kaspalinks.com)

KasGames is distributed under the [MIT license](LICENSE). Third-party components retain their own licenses.
