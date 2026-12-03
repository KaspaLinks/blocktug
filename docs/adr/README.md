# Architecture Decision Records – KasGames

Every decision lives in its own file. Summary:

| No. | Decision | Status |
|---|---|---|
| [0001](0001-mainnet-launch.md) | Public launch on mainnet, development on Testnet-10 | Accepted |
| [0002](0002-pull-counts-once-in-a-block.md) | A pull counts as soon as it is in a block | Accepted |
| [0003](0003-deposit-via-qr-and-kasware.md) | Deposit via QR code/address from any wallet, plus a KasWare button | Accepted |
| [0004](0004-return-address.md) | The remaining balance goes automatically to a return address given up front | Accepted |
| [0005](0005-key-in-the-browser.md) | Key in the browser, resumable sessions, 10 KAS deposit | Accepted |
| [0006](0006-pull-limit-10-per-second.md) | Max. 10 pulls/s, enforced in scoring (1 pull per DAA score) | Superseded by 0012 |
| [0007](0007-static-app-plus-leaderboard-backend.md) | Static web app + public nodes, a mini backend only for the leaderboard | Accepted |
| [0008](0008-kaspalinks-integration.md) | Kaspa Links: linking, claim link in the duel invite, tip link, no giveaways | Accepted |
| [0009](0009-domain-subdomain-kaspalinks.md) | Runs at blocktug.kaspalinks.com | Accepted, subdomain changed by 0024 |
| [0010](0010-open-source.md) | Open source from the start, MIT licence | Accepted |
| [0011](0011-duel-start-via-the-chain.md) | Duel start and opponent discovery through ready transactions on the chain | Proposed |
| [0012](0012-every-pull-counts-max-300.md) | Every confirmed pull counts, max. 300 per round, 2 s grace period | Accepted |
| [0013](0013-fixed-deposit-10-kas-9-lanes.md) | Fixed deposit of 10 KAS for everyone, 9 lanes, chain depth 3 | Accepted |
| [0014](0014-session-surplus-key-and-deposit.md) | A surplus below 1 KAS stays in the lanes, the deposit survives a reload, keys kept 30 days for late deposits | Accepted |
| [0015](0015-rejected-pull-lane-keeps-going.md) | After a rejected pull the lane keeps going; rejections do not count against 300 | Accepted |
| [0016](0016-rope-shows-relative-lead.md) | The rope shows the lead relative to the pulls | Accepted |
| [0017](0017-3d-scene-with-figures.md) | The round shows a 3D scene with figures (three.js bundled); the 2D rope stays as a fallback | Accepted |
| [0018](0018-pull-log-after-the-round.md) | After the round a pull log shows every transaction, linked to the explorer | Accepted |
| [0019](0019-first-test-directly-on-mainnet.md) | The first real test runs locally on mainnet (port 3410); the maintainer deposits and plays personally | Accepted |
| [0020](0020-shooting-gallery.md) | Shooting Gallery as the second game: every click a shot, points by accuracy, leaderboard in the browser | Accepted |
| [0021](0021-phone-on-wifi-via-https.md) | A second dev server on Wi-Fi for phones (port 3420, HTTPS with a self-signed certificate) | Accepted |
| [0022](0022-player-ui-in-english.md) | The player UI is in English | Accepted, docs language superseded by 0037 |
| [0023](0023-player-name.md) | Player name before the deposit, not unique, never on the chain; personal best and leaderboard per name | Accepted |
| [0024](0024-kasgames-and-kaspa-links.md) | Umbrella name KasGames (Tug of War, Shooting Gallery), teaser on kaspalinks.com/what-is-kaspa, subdomain kasgames.kaspalinks.com | Accepted |
| [0025](0025-hits-by-the-frame-seen.md) | Hits count by the frame seen (up to 100 ms back), hit targets are visible, Shooting Gallery in landscape on phones | Accepted |
| [0026](0026-broadcast-to-several-nodes.md) | Every transaction goes to up to three public nodes at once; accepted by the first, rejected only by all | Accepted |
| [0027](0027-phone-without-wifi-via-quick-tunnel.md) | Phone without Wi-Fi: mainnet test through a Cloudflare quick tunnel (port 3450); the address changes on every start | Accepted |
| [0028](0028-full-screen-and-kaspa-stream.md) | Full-screen button in the Shooting Gallery, explorer links to kaspa.stream on mainnet too, a quiet note on targets already hit | Accepted |
| [0029](0029-smoother-tug-of-war-on-phones.md) | Tug of War on phones: fewer pixels in the 3D scene (automatically fewer on slow devices), the counter counts up, "+N on the way" | Accepted |
| [0030](0030-node-fallback-and-watchdog.md) | Known nodes as a fallback when the resolvers fail; a watchdog reconnects on drops or stalls | Accepted |
| [0031](0031-phone-polish-tug-of-war-and-web-app.md) | Phones: Tug of War display, reason for the 2D rope, web app for the home screen (real full screen on the iPhone) | Accepted |
| [0032](0032-preview-on-kaspa-links.md) | Preview on Kaspa Links: kasgames.kaspalinks.com behind the operator password, teaser on /what-is-kaspa only for opted-in browsers | Accepted, preview access ended by 0039 |
| [0033](0033-connect-in-a-race.md) | The resolver and known nodes connect at the same time; the first ready node wins | Accepted |
| [0034](0034-kasgames-payload-tag.md) | Payload tag `kasgames:` (`kasgames:tug`, `kasgames:shot:NN`), fee based on the longest payload | Accepted |
| [0035](0035-setup-survives-interruptions.md) | Setting up the lanes survives dropped connections (split remembered, time limit); the countdown runs evenly | Accepted |
| [0036](0036-targets-move-up-and-down.md) | Shooting Gallery targets move up and down on their poles, each at its own pace | Accepted |
| [0037](0037-english-repo-and-kasgames-name.md) | The repository is in English and called KaspaLinks/kasgames; internal storage names stay `blocktug` | Accepted |
| [0038](0038-laptop-layout.md) | Laptop layout: Shooting Gallery as big as the window height allows, wider Tug of War, result in two columns | Accepted |
| [0039](0039-public-launch.md) | Public launch: no password, entry points on Kaspa Links, share card after the round, link preview, SECURITY.md | Accepted |
| [0040](0040-gift-round-covenant.md) | Gift a round: the giver's 10 KAS sit in a covenant, the link can play one round, the rest goes back (keyless after 7 days) | Accepted |
| [0041](0041-reflex-prototype.md) | Reflex: ten tries, every valid tap is a transaction with its reaction in the payload; average reaction with 1 s penalties; public leaderboard and CSV like the other games | Accepted |
| [0042](0042-block-hunt-prototype.md) | Block Hunt: every Kaspa block flies by as a target; a block 1, a block with an own hit 3, golden block (`00…`) 10 points; payload `kasgames:bh:`/`bo:<4 hex>`; public leaderboard like the other games | Accepted |
| [0043](0043-game-intros.md) | Game intros: four short steps with drawings before the first round of each game, then a short summary with "How it works" | Accepted |
