// Loads the SDK's WASM module in Node (synchronously) so transactions can be built offline.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { initSync } from '../vendor/kaspa/kaspa.js';

let loaded = false;
export function loadSdkForTests(): void {
  if (loaded) return;
  const wasm = readFileSync(fileURLToPath(new URL('../vendor/kaspa/kaspa_bg.wasm', import.meta.url)));
  initSync({ module: wasm });
  loaded = true;
}
