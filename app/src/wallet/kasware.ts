// ADR 0003: if a KasWare-compatible provider is present (extension or in-app browser), there is a deposit button.
// The game detects that the deposit has arrived through the UTXO subscription, not through the wallet.
import { KASWARE_NETWORK, NETWORK_LABEL } from '../config';
import { errorText } from '../lib/format';

interface KasWareProvider {
  requestAccounts(): Promise<string[]>;
  getNetwork(): Promise<string>;
  sendKaspa(toAddress: string, sompi: number, options?: { priorityFee?: number }): Promise<unknown>;
}

function provider(): KasWareProvider | null {
  const w = window as unknown as { kasware?: Partial<KasWareProvider> };
  const k = w.kasware;
  if (k && typeof k.requestAccounts === 'function' && typeof k.sendKaspa === 'function' && typeof k.getNetwork === 'function') {
    return k as KasWareProvider;
  }
  return null;
}

export function hasKasWare(): boolean {
  return provider() !== null;
}

type Result<T> = { ok: true; value: T } | { ok: false; reason: string };

async function checkedProvider(): Promise<Result<KasWareProvider>> {
  const k = provider();
  if (!k) return { ok: false, reason: 'No KasWare wallet found.' };
  try {
    const network = await k.getNetwork();
    if (network !== KASWARE_NETWORK) {
      return { ok: false, reason: `KasWare is set to "${network}". Please switch KasWare to ${NETWORK_LABEL}.` };
    }
  } catch (err) {
    return { ok: false, reason: `KasWare is not responding: ${errorText(err)}` };
  }
  return { ok: true, value: k };
}

/** Connects KasWare and returns the current address as a suggestion for the return address (ADR 0004). */
export async function connectKasWare(): Promise<Result<string>> {
  const checked = await checkedProvider();
  if (!checked.ok) return checked;
  try {
    const [address] = await checked.value.requestAccounts();
    if (!address) return { ok: false, reason: 'KasWare did not share an address.' };
    return { ok: true, value: address };
  } catch (err) {
    return { ok: false, reason: `Connection rejected: ${errorText(err)}` };
  }
}

/** A single wallet popup per session: the deposit. */
export async function depositWithKasWare(to: string, sompi: bigint): Promise<Result<true>> {
  const checked = await checkedProvider();
  if (!checked.ok) return checked;
  try {
    await checked.value.requestAccounts();
    await checked.value.sendKaspa(to, Number(sompi));
    return { ok: true, value: true };
  } catch (err) {
    return { ok: false, reason: `Deposit not sent: ${errorText(err)}` };
  }
}
