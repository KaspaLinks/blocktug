// ADR 0030: known public nodes as a fallback when the resolvers fail.
// On 2026-11-30 the resolvers repeatedly answered with Cloudflare 520/521 or not at all, while all nodes here
// were directly reachable (rusty-kaspa 2.0.1/2.1.0, synced). The browser also remembers which nodes worked last.
import { NETWORK, type Network } from '../config';

const HOSTS: Record<Network, string[]> = {
  'testnet-10': [
    'vector-10.kaspa.green',
    'quark-10.kaspa.red',
    'boson-10.kaspa.red',
    'electron-10.kaspa.blue',
    'electron-10.kaspa.stream',
    'proton-10.kaspa.stream',
  ],
  mainnet: ['kate.kaspa.red', 'leah.kaspa.red', 'eva.kaspa.green', 'ivy.kaspa.green'],
};

export const knownNodeUrls = (network: Network = NETWORK): string[] =>
  HOSTS[network].map((host) => `wss://${host}/kaspa/${network}/wrpc/borsh`);

const goodKey = (network: string) => `blocktug-nodes-${network}`;
/** How many recently working nodes the browser remembers */
const REMEMBER = 8;

export function rememberNode(url: string, network: Network = NETWORK): void {
  if (!url.startsWith('wss://')) return;
  try {
    const list = loadRemembered(network).filter((u) => u !== url);
    localStorage.setItem(goodKey(network), JSON.stringify([url, ...list].slice(0, REMEMBER)));
  } catch {
    // Storage not available: then only the fixed list
  }
}

function loadRemembered(network: Network): string[] {
  try {
    const raw = localStorage.getItem(goodKey(network));
    const list: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((u): u is string => typeof u === 'string' && u.startsWith('wss://') && u.includes(`/${network}/`)) : [];
  } catch {
    return [];
  }
}

/** Candidates for connecting directly: recently working ones first, then the fixed list shuffled. */
export function nodeCandidates(exclude: Iterable<string> = [], network: Network = NETWORK): string[] {
  const skip = new Set(exclude);
  const fixed = knownNodeUrls(network).sort(() => Math.random() - 0.5);
  return [...new Set([...loadRemembered(network), ...fixed])].filter((u) => !skip.has(u));
}
