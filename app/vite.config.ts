import { execFileSync, execSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { fileURLToPath } from 'node:url';
import type { Plugin, ServerOptions } from 'vite';
import { defineConfig } from 'vitest/config';

// ADR 0010: the commit hash of the running version is shown in the game.
function commitHash(): string {
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return 'unbekannt';
  }
}

// ADR 0005: strict Content Security Policy, no third-party scripts.
// In the dev server Vite needs inline styles and a WebSocket connection for HMR.
function contentSecurityPolicy(): Plugin {
  return {
    name: 'blocktug-csp',
    transformIndexHtml: {
      order: 'pre',
      handler(html, ctx) {
        const dev = Boolean(ctx.server);
        const policy = [
          "default-src 'self'",
          "script-src 'self' 'wasm-unsafe-eval'",
          `connect-src 'self' https: wss:${dev ? ' ws:' : ''}`,
          "img-src 'self' data:",
          dev ? "style-src 'self' 'unsafe-inline'" : "style-src 'self'",
          "font-src 'self'",
          "object-src 'none'",
          "base-uri 'none'",
          "form-action 'none'",
        ].join('; ');
        return html.replace('__CSP__', policy);
      },
    },
  };
}

// ADR 0021: phone on Wi-Fi. WebCrypto (key store, ADR 0005) only exists in a secure context,
// so not over http://192.168.…. `npm run dev:lan` therefore runs over HTTPS with a self-signed
// certificate for localhost and this machine's Wi-Fi addresses. It lives in `app/.cert/` (not in Git)
// and is regenerated when the addresses change.
function lanAddresses(): string[] {
  return Object.values(networkInterfaces())
    .flat()
    .filter((a) => a !== undefined && a.family === 'IPv4' && !a.internal)
    .map((a) => (a as { address: string }).address)
    .sort();
}

function devCertificate(): ServerOptions['https'] {
  const dir = fileURLToPath(new URL('./.cert/', import.meta.url));
  const keyFile = `${dir}key.pem`;
  const certFile = `${dir}cert.pem`;
  const sanFile = `${dir}san.txt`;
  const san = ['DNS:localhost', 'IP:127.0.0.1', ...lanAddresses().map((ip) => `IP:${ip}`)].join(',');
  const current = existsSync(sanFile) ? readFileSync(sanFile, 'utf8') : '';
  if (current !== san || !existsSync(keyFile) || !existsSync(certFile)) {
    mkdirSync(dir, { recursive: true });
    execFileSync(
      'openssl',
      [
        'req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes',
        '-days', '397', '-subj', '/CN=KasGames Dev',
        '-addext', `subjectAltName=${san}`, '-addext', 'extendedKeyUsage=serverAuth',
        '-keyout', keyFile, '-out', certFile,
      ],
      { stdio: 'ignore' },
    );
    writeFileSync(sanFile, san);
  }
  return { key: readFileSync(keyFile), cert: readFileSync(certFile) };
}

// Own modes `lan` and `mainnet`: Vite only blocks a second dev server in the same mode. That way port 3400 (Mac,
// browser pane), 3410 (mainnet) and 3420 (phone) run side by side. Each mode has its own cache so the
// servers do not get in each other's way while pre-bundling.
export default defineConfig(({ mode }) => {
  const lan = mode === 'lan';
  return {
    base: './',
    define: { __COMMIT__: JSON.stringify(commitHash()) },
    plugins: [contentSecurityPolicy()],
    ...(mode === 'development' || mode === 'production' || mode === 'test' ? {} : { cacheDir: `node_modules/.vite-${mode}` }),
    ...(lan ? { server: { host: true, https: devCertificate() } } : {}),
    // ADR 0027: phone without Wi-Fi through a Cloudflare quick tunnel (HTTPS with a real certificate, so a secure context).
    // Vite only allows foreign host names listed here; HMR runs through the tunnel on port 443.
    ...(mode.startsWith('tunnel') ? { server: { allowedHosts: ['.trycloudflare.com'], hmr: { clientPort: 443 } } } : {}),
    build: {
      target: 'es2022',
      assetsInlineLimit: 0,
      chunkSizeWarningLimit: 800,
      // Kaspa WASM recognises classes passed to it by their runtime name.
      rolldownOptions: {
        input: {
          main: fileURLToPath(new URL('./index.html', import.meta.url)),
          boards: fileURLToPath(new URL('./leaderboards/index.html', import.meta.url)),
          legal: fileURLToPath(new URL('./impressum/index.html', import.meta.url)),
        },
        output: { keepNames: true },
      },
    },
    test: { environment: 'node', include: ['test/**/*.test.ts'] },
  };
});
