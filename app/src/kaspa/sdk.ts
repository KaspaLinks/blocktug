// Loads kaspa-wasm32-sdk v2.1.0 (build web/kaspa-core) from vendor/kaspa.
// Vite recognises `new URL('kaspa_bg.wasm', import.meta.url)` in kaspa.js and ships the WASM module.
import init, * as kaspa from '../../vendor/kaspa/kaspa.js';

export { kaspa };

let loading: Promise<void> | undefined;

export function loadSdk(): Promise<void> {
  loading ??= init({}).then(() => {
    try {
      kaspa.initConsolePanicHook();
    } catch {
      // optional
    }
  });
  return loading;
}
