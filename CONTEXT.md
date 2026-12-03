# KasGames – Context & Glossary

KasGames (formerly BlockTug, ADR 0024, 0037) is a set of small games on Kaspa: Tug of War and the Shooting Gallery. Every pull and every shot is a real Kaspa transaction.
The games show how fast Kaspa is (10 blocks per second) and are promoted through kaspalinks.com.

This document is the project's shared language. Code, UI texts and docs use the terms exactly as written here. The UI takes its wording from the column "UI label".
Decisions are recorded as ADRs in `docs/adr/`.

## Scope

- **Audience of the first version:** the Kaspa community, i.e. people who already have their own wallet and their own KAS. Onboarding for crypto newcomers comes later.

## Game rules

- A **round** lasts **30 seconds**. So that both players share the same clock, it is measured on the chain: a round starts at a given DAA score and covers the next 300 DAA scores (10 BPS × 30 s). It is followed by 20 DAA scores of **grace period** (about 2 s), during which pulls that are still on their way can land (ADR 0012).
- **Sprint:** the score is the number of confirmed pulls in the round.
- **Duel:** whoever has more confirmed pulls at the end of the round wins. The rope shows the lead live (ADR 0016). A tie ends the duel in a draw.
- **Pull limit:** every confirmed pull counts, including several in the same block. At most **300** pulls count per player and round (ADR 0012, supersedes ADR 0006). The client sends at most 10 per second.
- **Amounts:** every player deposits **exactly 10 KAS**. It is split into 9 lanes so that everyone has the same top speed. A surplus of 1 KAS or more is refunded to the return address right away; a smaller one comes back with the payout (ADR 0013, 0014).
- **Sprint against the personal best:** in a sprint, the player's own personal best pulls on the other end of the rope.

## Glossary

| Term | Code | UI label | Meaning | Avoid |
|---|---|---|---|---|
| **KasGames** | – | KasGames | The umbrella name for the games and the name of the repository (ADR 0024, 0037). | BlockTug (old name; it survives only in internal identifiers such as storage keys) |
| **Pull** | `pull` | pull | A transaction a player sends during a round. A pull only counts once it is confirmed (see *Confirmed*). | click, tap (in the Shooting Gallery it is a *shot*) |
| **Round** | `round` | round | A time-boxed part of the game in which pulls are counted. | level, match (for a single round) |
| **Sprint** | `sprint` | Tug of War (solo) | Solo mode: one player, one round against the clock. The score is the number of confirmed pulls. | solo match, training |
| **Tug of War** | `sprint` (mode) | Tug of War | The first game: rope, figures, every pull a transaction. Sprint is its solo mode, duel its two-player mode. | rope pulling, "Tug" on its own |
| **Duel** | `duel` | duel | One-on-one mode: two players pull the rope at the same time. Comes about through an invite link, not through matchmaking. | match, PvP, battle |
| **Invite link** | `inviteLink` | invite link | A link with which a player brings a specific opponent into a duel. | lobby link |
| **Starter funds** | – | starter funds | KAS that a challenger can optionally send along to a friend through a Kaspa Links claim link so the friend can deposit (ADR 0008). | bonus, airdrop, free KAS |
| **Rope** | `rope` | rope | Shows the score in a duel: every confirmed pull moves the rope towards the player's side. | bar, score bar |
| **Finale** | `finale` | finale | The short scene after a round, before the result appears: the winners cheer, the losers fall over (ADR 0017). Can be skipped after 1 s. | outro, award ceremony |
| **Figure** | `figure` | figure | One of the little people in the 3D scene of a round (ADR 0017). Three figures per side pull the rope; the personal best's figures are semi-transparent. Figures are purely visual and have nothing to do with lanes. | avatar, player, sprite |
| **Session wallet** | `sessionWallet` | session wallet | A throwaway key that lives only in the browser and only for one session. It sends the pulls without a wallet popup. | burner, game wallet, hot wallet |
| **Deposit** | `deposit` | deposit | The one-off transfer of exactly 10 KAS from the player's wallet to the session wallet at the start (ADR 0013). | stake, bet |
| **Lane** | `lane` | lane | One of the 9 UTXOs the session wallet splits the deposit into. Each lane is a chain of pulls with at most 3 in flight at once (chain depth). | channel, slot |
| **Chain depth** | `chainDepth` | chain depth | How many pulls of a lane may be sent but not yet in a block at the same time. Fixed at 3. | pipeline, queue |
| **Session** | `session` | session | Everything from deposit to payout: a session can contain several sprints and duels. | login |
| **Return address** | `returnAddress` | return address | The player's own `kaspa:` address that receives the remaining balance at the end of a session. Entered before the deposit. | sender address, payout address |
| **Player name** | `playerName` | name | The name someone plays under. Entered together with the return address before the deposit; not unique and never put on the chain. Can be changed between rounds. Personal best and leaderboard are kept per player name (ADR 0023). | nickname, username, account, login |
| **Payout** | `payout` | payout | The transaction at the end of a session that sends the entire remaining balance to the return address. | sweep, withdrawal, refund |
| **Leaderboard** | `localBoard` (in the browser) | leaderboard | Ranking of the best results per game (Tug of War: pulls, Shooting Gallery: points). For now only in the browser, with the top 10 across all player names on this device. Later global, with every entry checked against the chain before it is stored (ADR 0007, 0023). | high-score table |
| **DAA score** | – | DAA score | Kaspa's running block counter (about 10 per second). KasGames uses it to measure round start, round end and grace period instead of device clocks. Parallel blocks can share a DAA score. | block height, timestamp |
| **Grace period** | `grace` | grace period | The 20 DAA scores (about 2 s) after the end of a round during which pulls still on their way are counted (ADR 0012). | overtime, extension |
| **Duel ID** | `duelId` | duel ID | Random identifier of a duel. Part of the invite link and of the payload of the ready transactions (ADR 0011). | match ID, room |
| **Confirmed** | `confirmed` | in a block | A pull is confirmed as soon as its transaction is in a block in the BlockDAG (see ADR 0002). | arrived, through, final |
| **Personal best** | `personalBest` | personal best | A player name's best sprint result, stored only in the browser (ADR 0023). In a sprint it pulls the other end of the rope: after x % of the round it stands at x % of its value. As long as there is no sprint of one's own yet, the starting value of 150 pulls (5 per second) applies. | high score, record, ghost |
| **Starting value** | – | starting value | The opponent in Tug of War while a player name has no personal best yet: 150 pulls, i.e. 5 per second. During the round the right-hand side shows "Starting value" with "to beat · 5 per second". | bot, AI opponent, default |
| **Shooting Gallery** | `gallery` | Shooting Gallery | The second game next to Tug of War: targets on conveyor belts, every click is a shot (ADR 0020). | shooter, shooting range |
| **Shot** | `shot` | shot | A pull in the Shooting Gallery. Carries its points in the payload (`kasgames:shot:NN`, formerly `BT1:s:NN`, ADR 0034). Hit and points are fixed at the click; they count only once in a block. | bullet, pull (in the Shooting Gallery) |
| **Target** | `target` | target | A target in the Shooting Gallery with five rings (10, 8, 6, 4, 2 points) and its row's multiplier (×1 to ×3). Travels along a belt and moves up and down on its pole while doing so (ADR 0036). | enemy |
| **Points** | `points` | points | The Shooting Gallery's score: the sum of the points of all shots that are in a block by the end of the grace period. | score, high score |
| **Magazine** | `magazine` | shots ready | The corks drawn on the Shooting Gallery's counter: as many shots as may be in flight at once (lanes × chain depth). Every confirmation gives one back. | ammo |
| **Pull log** | `pullLog` | pull log / shot log | The overview after a round: every pull as a box and as a list with transaction, block, block time and status, linked to the explorer (ADR 0018). Also shows how often "Pull" was pressed. | transaction history, log, history |
| **Block time** | – | block time | Measured time from *sent* to *confirmed* for a single pull. Shown in the game. | latency, ping |
| **Full screen** | – | full screen | View of the Shooting Gallery that shows only the game; toggled by a button at the top right of the field, and the choice sticks for the next rounds (ADR 0028). | kiosk mode |
| **Reflex** | `reflex` | Reflex | Third game: wait for the pad to turn green, then tap. Ten tries; every valid tap is a transaction with its reaction in the payload (`kasgames:rx:NNN`). Score: average reaction, lower is better; false starts, taps under 100 ms and misses count 1,000 ms. Ranked on the public leaderboard like the other games (ADR 0041). | reaction test, quick draw |
| **Block Hunt** | `blockhunt` | Block Hunt | Fourth game: every Kaspa block flies across the field as a target, and every tap is a shot and a transaction (`kasgames:bh:` plus four hex characters of the target's block hash, `kasgames:bo:` for a block that carries one of your own hits, `kasgames:bh:miss` for a miss). A block 1 point, a block that carries one of your own hits 3 (misses do not count), a golden block 10; points count once the shot is in a block. Ranked on the public leaderboard like the other games (ADR 0042). | block shooter |
| **Golden block** | `golden` | golden block | A block whose hash starts with `00`, about one in 256. In Block Hunt it is worth 10 points (ADR 0042). | lucky block |
| **Gift** | `gift` | gift | One round that someone (the giver) funds for a friend. The friend plays it from a gift link without a wallet; the rest goes back to the giver (ADR 0040). | voucher, free round |
| **Gift link** | `giftLink` | gift link | The link to a gift. It carries the player key after `#`, which can only make pulls into the gift lanes or give the gift back (ADR 0040). | claim link (that is Kaspa Links) |
| **Gift lane** | `giftLane` | – | A lane locked in the gift covenant: pulls must stay in it and leave at least its floor; everything else can only go to the giver (ADR 0040). | |

## Open technical questions (spikes on Testnet-10)

Before building the UI we test these assumptions. Each of them can overturn a decision.

1. **Notifications:** Do public nodes deliver block notifications (including transactions and payloads) quickly and completely enough to detect pulls in a block (ADR 0002) and ready transactions (ADR 0011)?
2. **Pull sequence:** Can a session wallet send 10 transactions per second? Variant A: chained transactions that each spend the unconfirmed output of the previous one. Variant B: split the deposit into several UTXOs up front. For B, mind the storage mass from KIP-9.
3. **Cost:** What is the actual fee per pull (1 input, 1 output, optional payload) at 100 sompi/gram since Toccata? This determines the minimum amount and the cost display.
4. **Performance on phones:** Can kaspa-wasm do 10 signatures per second on a mid-range phone without the UI stuttering (possibly with a web worker)?
5. **Clock:** How evenly do 300 DAA scores correspond to about 30 seconds? The display shows a countdown in seconds; scoring uses DAA scores.
6. **Kaspa Links:** Can the claim link flow be prefilled by URL (amount, title) so that the duel invite can open it directly?

The test page for 1–5 lives in `spike/`.

### Findings from reading the code (rusty-kaspa v2.1.0, WASM SDK v2.1.0), not yet measured on the network

- **Cost (question 3):** a pull (1 input, 1 output, payload `BT1:z:…`) has **1,646 grams** of mass. At the minimum fee rate of 100 sompi/gram it costs **0.00165 KAS**. A full round of 300 pulls therefore costs **≈ 0.49 KAS**. The minimum fee rate is hard-coded in the node and the SDK. Under load the priority fee rate can be higher.
- **Pull sequence (question 2):** the mempool accepts chained transactions. A block template, however, only includes transactions whose parents are no longer in the mempool. A child can therefore land in the block after its parent at the earliest, and a single chain manages at most about one pull per block. How close one gets depends on how quickly miners build new templates. Test 4 measures this.
- **Splitting costs because of KIP-9:** every output costs 10¹² / amount (in sompi) grams of storage mass; the maximum is 100,000 grams. 2 KAS give at most **4 lanes** (fee ≈ 0.075 KAS), 10 KAS at most **9 lanes** (≈ 0.08 KAS). A pull itself (1:1) has practically no storage mass.
- **Notifications (question 1):** the node attaches verbose data with all transaction IDs to block notifications. Test 1 measures whether public nodes pass this on completely.
- **SDK size:** the WASM module weighs 11.4 MB, 4.5 MB gzipped. For the real app on phones that is a loading-time concern.
- **Testnet:** in v2.1.0, Testnet-10 is the only supported testnet (it received Toccata).

### First measurement (2026-11-29, Mac, desktop app browser, public nodes via the resolver)

| | Testnet-10 (30 s) | Mainnet (20 s, read-only) |
|---|---|---|
| Blocks per second (received) | 5.2 | 9.55 |
| DAA score per second | 5.2 (2 to 11 per second) | 9.35 |
| Blocks with transaction IDs | 100 % | 100 % |
| Fee rate (priority / normal / low) | – | 100 / 100 / 100 sompi/g |
| Avg. transactions per block | – | 1.2 (almost only coinbase) |

Conclusions:

- **Question 1 answered:** public nodes deliver all blocks including transaction IDs. Other users' payloads arrived too. Detection via block notifications works.
- **Testnet-10 currently runs at only about half the block rate** and fluctuates a lot. A round of 300 DAA scores takes almost a minute there, and the pull limit is effectively about 5 per second. On mainnet, 300 DAA scores are about 32 s. Always judge testnet throughput results against the measured block rate, not against 10/s.
- **Fees:** mainnet currently sits at the minimum fee rate in every tier, so a pull costs the calculated 0.00165 KAS.
- **The delay "block timestamp → here" is no good as a latency measure**, because the timestamp comes from the miner and includes clock drift (mainnet p50 1.2 s, testnet 0.23 s). What counts is the time from sending → in a block from tests 3 to 5.

### Full measurement (2026-11-29, Mac, Safari 26, Testnet-10)

| Metric | Value |
|---|---|
| Blocks per second / DAA per second | 10.15 / 10.15 (6 to 16 per second); 321 blocks on 231 DAA scores |
| Signing per pull | 0.36 ms on average, p95 1 ms |
| Fee per pull | 164,600 sompi = 0.00165 KAS (all fee rate tiers at 100) |
| Single pull: send → in a block → accepted | 25 ms → 521 ms → 522 ms |
| Chain of 10 pulls | all in a block after 2.56 s, i.e. **3.9 pulls/s**; gap between links p50 169 ms, max 848 ms |
| Burst of 10 s, 40 lanes, chain depth 3 | 100 sent, 100 in a block, **10/s**; send → block p50 600 ms, p95 1.26 s |
| Of these, countable under ADR 0006 | only 16; rule dropped, see ADR 0012 |
| Payout, 40 inputs | mass 47,866 g, fee 0.045 KAS, in a block after 1.0 s |

Conclusions:

- **Question 2:** a single chain manages about 4 pulls per second. With several lanes, 10 per second is reachable. Still open: whether the **4 lanes** that a 2 KAS deposit allows are enough. The burst ran with 40 lanes because the faucet had delivered 10,000 tKAS. Next run: spike v0.1.1 with 4 and 9 lanes.
- **Question 4:** not an issue on the Mac. The run on a phone is still missing.
- **Question 5:** 300 DAA scores corresponded to 29.6 s. Testnet-10's block rate, however, varies from hour to hour (5.2/s earlier).
- Miners batch transactions: about 0.6 s pass from sending to the block, and several pulls land in the same block. The rope therefore moves in small jumps rather than smoothly. The animation should smooth this out.

### Lane measurement (2026-11-29, spike v0.1.1, Mac/Safari, Testnet-10)

| Lanes × chain depth | in a block per s | send → block p50 / p95 | only in grace period | max pulls in one DAA score |
|---|---|---|---|---|
| 4 × 2 | 6.9 | 0.78 / 1.86 s | 0 | 4 |
| 4 × 3 | 7.9 | 1.29 / 1.78 s | 0 | 4 |
| 9 × 2 | 9.6 | 1.02 / 1.80 s | 12 | 9 |
| 9 × 3 | 10.0 | 1.08 / 1.73 s | 4 | 9 |

In addition: a single pull took 1.0 s to the block, a chain of 10 pulls 2.7/s. All pulls arrived; none fell outside the grace period.

- **Question 2 answered:** 10 pulls per second need about 9 lanes with chain depth 3. This leads to ADR 0013 (fixed deposit of 10 KAS).
- The time send → block varies between runs on Testnet-10 (0.5 to 1.3 s p50). **Still open:** the same measurement on mainnet with real KAS (cost per 10 s burst ≈ 0.17 KAS plus splitting).
- **Question 4 still open:** all runs so far on the Mac. A run on a phone is missing.

### First real sessions of the app (2026-11-30, Mac, desktop app browser pane, Testnet-10, Shooting Gallery)

The maintainer played two sessions by hand, one round of the Shooting Gallery each. Session 1 was evaluated from the chain (API api-tn10.kaspa.org) because the shot log was lost when the page reloaded. Session 2 was read from the shot log in the browser.

| Metric | Session 1 (`kaspatest:qq7vx95p…`) | Session 2 (`kaspatest:qpzyd0zq…`) |
|---|---|---|
| Deposit | 1,000 tKAS in one transaction, 14:10:24 | not evaluated |
| Splitting | in a block 10 s after the deposit, 9 lanes × 1.102 tKAS, **990 tKAS surplus refunded to the return address right away**, fee 0.0818 tKAS | not evaluated |
| Shots (clicks → transactions) | 90 → 90, all accepted and in a block, **0 rejected** | 95 → 95, all in a block, **0 rejected** |
| Send → in a block | not measured | min 0.20 s, **p50 0.75 s**, p90 1.33 s, p95 1.46 s, max 1.64 s |
| Blocks with own shots | 37, up to 6 shots in one block | 45 |
| Click rate | 3 per second on average | at most 6 per second |
| Score | 17 hits, 138 points | 24 hits, 320 points |
| Fee per shot | 164,800 sompi at 1,632 g mass | 0.15656 tKAS for the round |
| Payout | 9 inputs → 1 output, mass 10,568 g, fee 0.0106 tKAS, 9.7593 tKAS to the return address, 14:14:09 | still open |
| Cost of the session | 0.2407 tKAS (splitting 0.0818 + shots 0.1483 + payout 0.0106) | |

After that, two more rounds in session 2 (from the log in the browser):

| Round | Clicks → transactions | Send → in a block p50 / p95 / max | Blocks | Peak per second | Result |
|---|---|---|---|---|---|
| Shooting Gallery, 14:19 | 49 → 49, all in a block, 0 rejected | 0.70 / 1.36 / 1.50 s | 28 | 5 | 19 hits, 5 of them in the centre, 296 points |
| Tug of War, 14:21 | 188 → 188, all in a block (3 in the grace period), 0 rejected | 0.70 / 1.35 / 1.82 s | 53 | 8 | 188 pulls, fees 0.3098 tKAS |

Conclusions:

- **The whole session runs against real nodes**: deposit, splitting including the surplus refund (ADR 0013, 0014), round and payout. Until now this had only been checked against the demo chain.
- **Rejections (ADR 0015):** 0 of 422 transactions: 234 shots in three rounds (90 + 95 + 49) and 188 pulls in one round of Tug of War. Send → in a block is steady at 0.7 s median and below 2 s maximum.
- **The points are verifiable on the chain:** the payloads `BT1:s:NN` of the 90 shots of session 1 add up to exactly the 138 points and 17 hits on the leaderboard.
- **The bottleneck was clicking, not the chain:** 3 to 6 shots per second are far below the limit of 10. More than 300 shots per round are hardly possible by hand.
- **A shot pays 16 g too much:** its payload is 4 bytes shorter than a pull's, but it pays the pull mass of 1,648 g. That is 1,600 sompi or 1 % per shot. Deliberately left as is (one fee for both games).
- **Gap at the start of session 1:** after the first 3 shots, none landed in a block for 7 seconds. It is unclear whether the player paused or something hung. Next time, download the shot log as CSV before the page reloads.
- **Resolver outage:** from about 14:13 the resolvers `*.kaspa.green` answered with Cloudflare 520/521 and `sean.kaspa.stream` not at all. The app showed "not connected yet" and later got back onto the network by itself.
- **Question 4 still open:** these rounds also ran on the Mac. For phones there is now `npm run dev:lan` (ADR 0021).

### Gift lane covenant (2026-12-01, SilverScript 3ed9733, consensus engine with covenants)

| Metric | Value |
|---|---|
| Redeem script | 490 bytes |
| Signature script pull / give-back / expire | 666 / 671 / 605 bytes |
| Compute budget needed pull / give-back / expire | 10 / 10 / 0 units (102,101 / 102,092 / 1,958 script units) |
| Mass of a gift pull with the longest payload | ≈ 2,253 g, 0.00225 KAS at 100 sompi/g (a normal pull: 1,656 g) |
| Gift budget | 42 pulls per lane, 378 per gift ≈ 0.85 KAS at the minimum fee rate |
