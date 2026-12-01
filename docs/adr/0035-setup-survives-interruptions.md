# 0035 – Setting up the lanes survives dropped connections, the countdown runs evenly

- **Status:** Accepted; extends ADR 0013, 0014 and 0030
- **Date:** 2026-11-30

## Context

On an iPhone, KasGames hung after the deposit on mainnet at "Deposit received. Preparing your game …". The fee query to the node had no time limit. On the iPhone the connection often drops, for example when switching to the wallet to deposit. The app then waited forever, and the game state stayed locked.

In addition, the countdown seconds in Tug of War sometimes lagged behind. The display was computed only from the DAA score, and that arrives in bursts.

Another work session had started on this the same evening without finishing it. That state was taken over and completed.

## Decision

- **Time limit:** the fee query now has a time limit of 3 s. If it runs out, the minimum fee rate applies.
- **Remember the split transaction:** it is stored in the session before sending (`pendingSplit`). Afterwards the app checks the session wallet's UTXO set to see whether the 9 lanes are in a block. It no longer waits for a block notification. After a dropped connection or reload it continues from there instead of splitting again.
- **Older sessions:** a session that already split without storing it recognises its 9 lanes in the UTXO set and adopts them (`findSplitLanes`). This concerns sessions from older versions.
- **No result after 24 s:** the deposit screen offers "Check setup again" or "Return funds".
- **Countdown:** between two DAA notifications it keeps counting evenly for up to one second and never jumps upwards. Whether a phase ends is still decided by the chain only.

## Consequences

- The maintainer's hanging session can be resumed or paid out with this version by reloading.
- A step-by-step test on the iPhone with a real switch to the wallet is still missing.
