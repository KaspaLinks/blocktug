import { createRequire } from 'node:module';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { expect, it } from 'vitest';

type WalletBuild = typeof import('../src/wallet/sessionWallet') & {
  sdk: typeof import('../vendor/kaspa/kaspa.js');
};

it('signs split, pull and payout with the minified Kaspa SDK', async () => {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const entry = 'virtual:production-wallet-test';
  const result = await build({
    root,
    logLevel: 'silent',
    plugins: [{
      name: 'production-wallet-test',
      resolveId: (id) => id === entry ? '\0' + entry : undefined,
      load: (id) => id === '\0' + entry
        ? "export * from '/src/wallet/sessionWallet.ts'; export * as sdk from '/vendor/kaspa/kaspa.js';"
        : undefined,
    }],
    build: { write: false, rolldownOptions: { input: entry, preserveEntrySignatures: 'strict' } },
  });
  if ('close' in result && 'on' in result) throw new Error('Expected a single production build.');
  const chunk = (Array.isArray(result) ? result : [result]).flatMap((bundle) => bundle.output)
    .find((file) => file.type === 'chunk' && file.isEntry);
  if (!chunk || chunk.type !== 'chunk') throw new Error('No bundled wallet module.');

  const temp = await mkdtemp(join(tmpdir(), 'kasgames-wallet-test-'));
  try {
    const moduleFile = join(temp, 'wallet.mjs');
    await writeFile(moduleFile, chunk.code);
    const { sdk, SessionWallet, generatePrivateKeyHex } = createRequire(import.meta.url)(moduleFile) as WalletBuild;
    sdk.initSync({ module: await readFile(join(root, 'vendor/kaspa/kaspa_bg.wasm')) });

    const wallet = new SessionWallet(generatePrivateKeyHex());
    const returnAddress = new SessionWallet(generatePrivateKeyHex()).address;
    const { lanes, tx: split } = wallet.buildSplit([
      { txId: 'aa'.repeat(32), index: 0, amount: 1_000_000_000n, blockDaaScore: 100n },
    ], returnAddress, 100);
    const { tx: pull, next } = wallet.buildPull(lanes[0]!, wallet.pullFee(100));
    const [payout] = wallet.buildPayout([next, ...lanes.slice(1)], returnAddress, 100);
    for (const tx of [split, pull, payout!.tx]) {
      for (const input of tx.inputs) {
        expect(input.signatureScript).toMatch(/^[a-f0-9]{132}$/i);
        input.free();
      }
    }
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}, 15_000);
