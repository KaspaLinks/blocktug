# 0025 – Hits count by the frame the player saw; hit targets are visible; Shooting Gallery in landscape on phones

- **Status:** Accepted; extends ADR 0020
- **Date:** 2026-11-30

## Context

After their rounds on Testnet-10 the maintainer had the impression that hits on a target were not always detected. The code had two causes:

1. **Delay:** scoring used the targets' position at the moment the click reached the code. The player, however, sees an older frame: display and input cost about 30 to 50 ms on a computer and up to about 100 ms on a phone. The top row moves 205 field units per second with a radius of 24 units. An offset of 60 ms costs two rings there, and at the trailing edge a hit becomes a miss.
2. **Targets already hit:** a target only takes one hit until Kaspa confirms it (ADR 0020). Until then it stood there unchanged. A second shot at it did not count, and its mark was even painted onto the target.

In addition, the maintainer wanted to play on the phone in landscape at full width. In portrait the field is only about 340 px wide, and the small targets are then about 23 px across.

## Decision

- **Scoring by the frame seen:** the basis is the time of the click (`event.timeStamp`). The best hit the targets would have offered in the 50 ms (mouse) or 100 ms (touch) before it is scored (`GalleryField.aimSeen`). That is slightly generous, but the same for everyone.
- **One hit per target stays.** Several hits on a standing target would reward hammering on the large bottom target. That contradicts the goal that accuracy counts.
- **Hit targets are visible right away:** they get darker and a pulsing rim until they flip over in the block. Another shot at them shows "Already hit". Misses leave their mark behind the targets, not on them.
- **Landscape on phones:** in landscape (height up to 560 px) header and footer disappear during the Shooting Gallery. The field gets as large as the height allows, with points and numbers next to it. In portrait, touch devices show a hint to rotate the phone.

## Consequences

- Points from rounds before this change were scored a little more strictly. The leaderboard is only local, so that stays as it is.
- In landscape at 844 × 390 px the field is about 567 px wide instead of 343 px, so the targets are about 1.65 times as large. It cannot get larger because the height is limited and the 3:2 aspect ratio is fixed.
- Whether it really feels better on a phone is only verified once the maintainer has played it there (`npm run dev:lan`).
- In the dev server the running Shooting Gallery is available as `window.__blocktugGallery` for targeted shooting.
