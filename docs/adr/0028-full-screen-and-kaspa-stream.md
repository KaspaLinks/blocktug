# 0028 – Full-screen button in the Shooting Gallery, explorer links to kaspa.stream, a quiet note on targets already hit

- **Status:** Accepted; extends ADR 0018 and 0025
- **Date:** 2026-11-30

## Context

The maintainer played the Shooting Gallery on a phone through the tunnel on mainnet (ADR 0027). The feedback:

- A button to see the game on the whole screen.
- The boxes in the shot log should lead to kaspa.stream. On mainnet they linked to explorer.kaspa.org, which shows a Cloudflare check first.
- The note "Already hit · falls when Kaspa confirms" (ADR 0025) was too cluttered in the heat of the game.

## Decision

- **Full screen:** a button sits at the top right of the playing field.
  - It switches on a full-screen view: header, footer and notices disappear and the field fills the screen. In landscape the numbers sit next to it, in portrait above it. This works everywhere, including the iPhone.
  - Where the browser supports it (Android, computers, iPad), the button also switches on the browser's real full screen. On Android phones it also rotates to landscape. Safari on the iPhone cannot do this for web pages.
  - The choice applies to the following rounds (`localStorage`). After the round the result appears normally. "Play again" requests the browser's full screen again, because browsers only allow this directly after a click.
- **Explorer:** on mainnet too, transaction, block and address go to `kaspa.stream` (`/transactions/`, `/blocks/`, `/addresses/`), just as on Testnet-10 they go to `tn10.kaspa.stream`.
- **Target already hit:** instead of a large note, a small, faint "falls when confirmed" appears, and only once per hit: on the first further shot at the hit target. Further shots at it stay silent until it has flipped over and stood up again. That the target is taken is shown by its dark, pulsing rim (ADR 0025). For a while only "already hit" was shown there; the maintainer wanted the explanation back, just not on every shot.

## Consequences

- On the iPhone, Safari's bars stay visible in the full-screen view. Truly borderless would only work as a web app on the home screen. That, however, would have its own storage, i.e. separate sessions.
- kaspa.stream only shows data after its own browser check. In the desktop app's browser pane no transaction loaded on 2026-11-30; on the phone it did. Whether kaspa.stream shows older transactions is open: a transaction from the pruning point was listed there as "Unknown".
