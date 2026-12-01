# 0031 – Phones: Tug of War display, reason for the 2D rope, web app for the home screen

- **Status:** Accepted; extends ADR 0017, 0028 and 0029
- **Date:** 2026-11-30

## Context

Feedback from the maintainer after rounds on an iPhone through the tunnel:

- **Full screen:** the button from ADR 0028 changed nothing visible in landscape. Safari on the iPhone does not allow web pages a real full screen, and landscape already hides header and footer. Safari's bars take away about a quarter of the height in landscape.
- **Tug of War:** the "You" number sat higher than "Your best", because "+N on the way" (ADR 0029) made the left column taller.
- **2D rope:** on the iPhone the 2D rope appeared instead of the 3D figures, without saying why. Possible causes are "Reduce motion" in the settings, a 3D scene that did not load, or graphics that Safari reset.

## Decision

- **Web app:** manifest (`display: fullscreen`), app icon and the Apple meta tags (`apple-mobile-web-app-capable`, status bar `black-translucent`).
  - Via "Share → Add to Home Screen" the game runs without browser bars, including on the iPhone.
  - The icon is a target, generated without an image library (`app/public/`).
- **Tug of War:** "+N on the way" sits below the number without shifting the columns. During a round, the network and session bars are hidden on narrow screens.
- **2D rope with a reason:** below the rope a small line says why the simple view is shown, e.g. "Simple view: “Reduce motion” is on in your device settings."

## Consequences

- On the iPhone a web app on the home screen has **its own storage**, separate from Safari. It does not see a session started in Safari, and vice versa. The payout happens on the next visit wherever the session ran.
- Through the quick tunnel (ADR 0027) the icon points to the current tunnel address. After the tunnel restarts it leads nowhere. It only becomes permanently usable with a fixed address (ADR 0024).
- On mainnet the yellow warning bar is hidden on phones during a round. Before the deposit and between rounds it is still shown.
