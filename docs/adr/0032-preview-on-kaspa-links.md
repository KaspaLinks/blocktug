# 0032 – Preview on Kaspa Links: own subdomain behind the operator password

- **Status:** Accepted; implements ADR 0024 as a preview. Preview access ended by ADR 0039 (public launch)
- **Date:** 2026-11-30

## Context

The maintainer wants to integrate KasGames into Kaspa Links the way it will be later, but visible only to themselves for now. ADR 0024 specifies:

- The game runs on its own subdomain.
- A teaser goes onto `kaspalinks.com/what-is-kaspa`.

Three options were weighed; the first was chosen:

1. **Operator password on the Kaspa Links server:** the password already exists and protects other operator pages. No new service is needed.
2. **Cloudflare Pages with Cloudflare Access:** separate from the server, but needs more setup in the Cloudflare account.
3. **No protection, just unlinked:** new subdomains show up in certificate transparency logs and get found.

## Decision

- **Game:** `kasgames.kaspalinks.com` serves the static mainnet build (`npm run build:mainnet`) through Caddy, behind Basic Auth with the operator password.
  - The CSP is also sent as an HTTP header, with `frame-ancestors 'none'` (ADR 0005, 0009).
  - `/assets/*` is cached for a year, everything else is revalidated.
- **Files:** on the server the game files live outside the release directory (`KASGAMES_DIR`), because a Kaspa Links release replaces everything in it. Caddy mounts them read-only.
- **Teaser:** it only appears on `/what-is-kaspa` in a browser that has the cookie `kl_preview_kasgames`. It is set through `/api/admin/preview?kasgames=on`, which is also behind the operator password. "hide" in the teaser removes it again.
  - The teaser says right away that you need your own wallet and exactly 10 KAS.
  - It links to "How do I get a Kaspa wallet?" on the same page.
- **Manifest:** the manifest link has `crossorigin="use-credentials"` so that it loads behind Basic Auth.

## Consequences

- The maintainer creates the DNS record `kasgames` in Cloudflare, proxied like `www`. Caddy obtains the certificate itself.
- The game needs one Kaspa Links release (Caddy block, compose volume, teaser) and two lines in the server's environment (`KASGAMES_HOST`, `KASGAMES_DIR`). After that, a new game build only needs new files in `KASGAMES_DIR`, no release.
- To open it, the browser asks for user name and password once. On the iPhone this also applies to the home-screen app (ADR 0031).
- For the public launch, Basic Auth and the cookie go away. Then the teaser is shown to everyone (ADR 0024).
