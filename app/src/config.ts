// Fixed game rules and network settings. Terms as in the glossary (CONTEXT.md).

export type Network = 'testnet-10' | 'mainnet';

/** ADR 0001: players cannot switch networks. Mainnet only through its own build. */
export const NETWORK: Network = import.meta.env.VITE_NETWORK === 'mainnet' ? 'mainnet' : 'testnet-10';
export const IS_MAINNET = NETWORK === 'mainnet';
export const ADDRESS_PREFIX = IS_MAINNET ? 'kaspa' : 'kaspatest';
export const COIN = IS_MAINNET ? 'KAS' : 'tKAS';
export const NETWORK_LABEL = IS_MAINNET ? 'Mainnet' : 'Testnet-10';
/** Value of `kasware.getNetwork()` for this build's network. */
export const KASWARE_NETWORK = IS_MAINNET ? 'kaspa_mainnet' : 'kaspa_testnet_10';
/**
 * Links into the explorer, kaspa.stream on both networks (ADR 0018, 0028). explorer-tn10.kaspa.org was paused on
 * 2026-11-30 (HTTP 402); explorer.kaspa.org shows a Cloudflare check first.
 */
export const EXPLORER = IS_MAINNET
  ? {
      tx: (id: string) => `https://kaspa.stream/transactions/${id}`,
      block: (hash: string) => `https://kaspa.stream/blocks/${hash}`,
      address: (address: string) => `https://kaspa.stream/addresses/${address}`,
    }
  : {
      tx: (id: string) => `https://tn10.kaspa.stream/transactions/${id}`,
      block: (hash: string) => `https://tn10.kaspa.stream/blocks/${hash}`,
      address: (address: string) => `https://tn10.kaspa.stream/addresses/${address}`,
    };
export const FAUCET_URL: string | null = IS_MAINNET ? null : 'https://faucet-tn10.kaspanet.io/';
export const REPO_URL = 'https://github.com/KaspaLinks/blocktug';

export const SOMPI_PER_KAS = 100_000_000n;

/** ADR 0013: every player deposits exactly 10 KAS. */
export const DEPOSIT_SOMPI = 10n * SOMPI_PER_KAS;
/** ADR 0013: 9 equal lanes from one split transaction. */
export const LANE_COUNT = 9;
/** ADR 0013: at most 3 pulls per lane in flight that are not in a block yet. */
export const CHAIN_DEPTH = 3;

/** ADR 0012: a round covers 300 DAA scores, followed by 20 DAA scores of grace period. */
export const ROUND_DAA = 300n;
export const GRACE_DAA = 20n;
/** ADR 0012: at most 300 pulls per player and round. */
export const MAX_PULLS_PER_ROUND = 300;
/** ADR 0012: the client sends at most 10 pulls per second. */
export const MIN_PULL_INTERVAL_MS = 100;
/** Countdown before the round, about 3 seconds. */
export const COUNTDOWN_DAA = 30n;
/** After the grace period, wait this long for block notifications before scoring. */
export const SETTLE_DAA = 10n;

/** Lanes below 0.2 KAS get expensive because of the storage mass (KIP-9). */
export const MIN_LANE_SOMPI = 20_000_000n;
/** ADR 0014: a surplus of 1 KAS or more goes back right away, a smaller one stays in the lanes. */
export const REFUND_MIN_SOMPI = SOMPI_PER_KAS;
/** ADR 0014: keys of finished sessions are kept for 30 days to pay out late deposits. */
export const KEY_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
/** The minimum fee rate since Toccata, sompi per gram. */
export const MIN_FEERATE = 100;

/**
 * ADR 0034: every transaction carries the tag `kasgames:` in its payload so explorers can recognise it
 * (e.g. kaspa.stream). Previously `BT1:` (ADR 0011, 0020); old transactions keep that.
 */
export const KASGAMES_PAYLOAD_PREFIX = 'kasgames:';
/** Payload of every pull in Tug of War (sprint) */
export const SPRINT_PULL_PAYLOAD = `${KASGAMES_PAYLOAD_PREFIX}tug`;
/** Payload of a shot in the Shooting Gallery: tag plus points, two digits, e.g. `kasgames:shot:24` (ADR 0020, 0034). */
export function shotPayload(points: number): string {
  return `${KASGAMES_PAYLOAD_PREFIX}shot:${String(Math.max(0, Math.min(99, Math.round(points)))).padStart(2, '0')}`;
}
/**
 * Block Hunt (ADR 0042): a shot carries the first four hex characters of the target's block hash,
 * `kasgames:bh:a3f9`, or `kasgames:bh:miss`. A hit on a block that carries one of your own hits is
 * `kasgames:bo:a3f9`. All are as long as `kasgames:shot:99`, so the fee stays the same.
 */
export function blockHuntPayload(hash: string | null, own = false): string {
  const valid = hash !== null && /^[0-9a-f]{4}/i.test(hash);
  return `${KASGAMES_PAYLOAD_PREFIX}${valid && own ? 'bo' : 'bh'}:${valid ? hash.slice(0, 4).toLowerCase() : 'miss'}`;
}
/** Reflex (ADR 0041): a tap carries its reaction time in ms, capped at 999: `kasgames:rx:243`. */
export function reflexPayload(reactionMs: number): string {
  return `${KASGAMES_PAYLOAD_PREFIX}rx:${String(Math.max(0, Math.min(999, Math.round(reactionMs)))).padStart(3, '0')}`;
}
/** A pull's fee is calculated with the longest payload so it is enough for every pull, shot and tap. */
export const FEE_REFERENCE_PAYLOAD = shotPayload(99) + (IS_MAINNET ? ':' + '0'.repeat(32) : '');
/** Starting value of the personal best while there is no sprint of one's own yet (5 pulls per second). */
export const DEFAULT_PERSONAL_BEST = 150;
/** ADR 0026: this many extra nodes receive every transaction in addition to the main node. */
export const BACKUP_NODES = 2;
