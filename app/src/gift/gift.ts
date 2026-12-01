// Gifts (ADR 0040): someone funds one round for a friend. The friend gets a link, plays one
// round without a wallet, and the rest goes back to the giver. The money sits in gift lanes
// (covenant/gift_lane_v1.sil), so the link can only play, never withdraw.
import { ADDRESS_PREFIX, LANE_COUNT, MAX_PULLS_PER_ROUND } from '../config';
import { kaspa } from '../kaspa/sdk';
import { checkPlayerName } from '../game/playerName';
import type { PrivateKey } from '../../vendor/kaspa/kaspa.js';
import { GiftLaneWallet, scriptPublicKeyOf, xOnlyPublicKey, type GiftTerms } from './giftLane';
import type { StoredGift } from '../wallet/keyStore';

/** Pulls per lane the gift pays for: one round spread over the lanes, plus a quarter for uneven lanes. */
export const GIFT_PULLS_PER_LANE = BigInt(Math.ceil((MAX_PULLS_PER_ROUND / LANE_COUNT) * 1.25));
/** Fee headroom: the gift still works if the network fee rate doubles. */
export const GIFT_FEE_HEADROOM = 2n;
/** How long the friend has; after that anyone can send the gift back to the giver. */
export const GIFT_DAYS = 7;
/** DAA scores per day at 10 blocks per second */
export const DAA_PER_DAY = 864_000n;
export const GIFT_LINK_PREFIX = '#gift=';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** The player key of a gift, derived from the session key that funded it (so the giver can rebuild the link). */
export function giftPlayerKeyHex(sessionKeyHex: string): string {
  for (let counter = 0; counter < 16; counter++) {
    const preimage = Array.from(encoder.encode(`kasgames:gift-player:v1:${counter}:`), (b) => b.toString(16).padStart(2, '0')).join('') + sessionKeyHex;
    const candidate = kaspa.sha256FromBinary(preimage).toLowerCase();
    try {
      new kaspa.PrivateKey(candidate).free();
      return candidate;
    } catch {
      // outside the curve order: astronomically rare, try the next counter
    }
  }
  throw new Error('Could not derive a gift key.');
}

/** Terms before the floor is known; the floor depends on the lane amount of the split. */
export function provisionalGiftTerms(player: PrivateKey, senderAddress: string, daaNow: bigint): GiftTerms {
  return {
    playerPublicKey: xOnlyPublicKey(player),
    floor: 1n,
    maxPullFee: 100_000_000n,
    maxReturnFee: 100_000_000n,
    deadline: daaNow + BigInt(GIFT_DAYS) * DAA_PER_DAY,
    senderScriptPublicKey: scriptPublicKeyOf(senderAddress),
  };
}

/**
 * Final terms for lanes of `laneAmount` each: fees at the minimum fee rate with headroom, and a floor
 * that leaves each lane `GIFT_PULLS_PER_LANE` pulls. That is the whole budget: one round.
 */
export function finalGiftTerms(provisional: GiftTerms, player: PrivateKey, laneAmount: bigint): GiftTerms {
  const probe = new GiftLaneWallet(player, provisional);
  const pull = probe.pullFee(100);
  const back = probe.returnFee(100);
  const floor = laneAmount - pull * GIFT_PULLS_PER_LANE;
  if (floor <= 0n) throw new Error('The lanes are too small for a gift round.');
  return { ...provisional, floor, maxPullFee: pull * GIFT_FEE_HEADROOM, maxReturnFee: back * GIFT_FEE_HEADROOM };
}

export function storedGift(terms: GiftTerms, laneAddress: string, senderName: string): StoredGift {
  return {
    laneAddress,
    floor: terms.floor.toString(),
    maxPullFee: terms.maxPullFee.toString(),
    maxReturnFee: terms.maxReturnFee.toString(),
    deadline: terms.deadline.toString(),
    senderName,
  };
}

export function termsFromStored(gift: StoredGift, player: PrivateKey, senderAddress: string): GiftTerms {
  if (!gift.floor || !gift.maxPullFee || !gift.maxReturnFee || !gift.deadline) throw new Error('This gift is incomplete.');
  return {
    playerPublicKey: xOnlyPublicKey(player),
    floor: BigInt(gift.floor),
    maxPullFee: BigInt(gift.maxPullFee),
    maxReturnFee: BigInt(gift.maxReturnFee),
    deadline: BigInt(gift.deadline),
    senderScriptPublicKey: scriptPublicKeyOf(senderAddress),
  };
}

export interface GiftLinkData {
  playerKeyHex: string;
  senderAddress: string;
  senderName: string;
  floor: bigint;
  maxPullFee: bigint;
  maxReturnFee: bigint;
  deadline: bigint;
}

function base64url(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64url(text: string): Uint8Array {
  const padded = text.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((text.length + 3) % 4);
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
}

/** The part after `#`: it never reaches a server, like the claim code of a Kaspa Links claim link. */
export function giftLinkFragment(d: GiftLinkData): string {
  const json = JSON.stringify({
    v: 1,
    k: d.playerKeyHex,
    s: d.senderAddress,
    n: d.senderName,
    f: d.floor.toString(),
    p: d.maxPullFee.toString(),
    r: d.maxReturnFee.toString(),
    d: d.deadline.toString(),
  });
  return GIFT_LINK_PREFIX + base64url(encoder.encode(json));
}

const decimal = (value: unknown): bigint => {
  if (typeof value !== 'string' || !/^[1-9][0-9]{0,17}$/.test(value)) throw new Error('bad number');
  return BigInt(value);
};

/** Reads a gift link's fragment. Returns null for anything that is not a valid gift for this network. */
export function parseGiftFragment(hash: string): GiftLinkData | null {
  if (!hash.startsWith(GIFT_LINK_PREFIX)) return null;
  try {
    const raw = JSON.parse(decoder.decode(fromBase64url(hash.slice(GIFT_LINK_PREFIX.length)))) as Record<string, unknown>;
    if (raw.v !== 1 || typeof raw.k !== 'string' || !/^[0-9a-f]{64}$/.test(raw.k)) return null;
    if (typeof raw.s !== 'string' || !raw.s.startsWith(`${ADDRESS_PREFIX}:`) || !kaspa.Address.validate(raw.s)) return null;
    const name = typeof raw.n === 'string' ? raw.n : '';
    const checked = name ? checkPlayerName(name) : null;
    return {
      playerKeyHex: raw.k,
      senderAddress: raw.s,
      senderName: checked?.ok ? checked.name : '',
      floor: decimal(raw.f),
      maxPullFee: decimal(raw.p),
      maxReturnFee: decimal(raw.r),
      deadline: decimal(raw.d),
    };
  } catch {
    return null;
  }
}

export function termsFromLink(d: GiftLinkData, player: PrivateKey): GiftTerms {
  return {
    playerPublicKey: xOnlyPublicKey(player),
    floor: d.floor,
    maxPullFee: d.maxPullFee,
    maxReturnFee: d.maxReturnFee,
    deadline: d.deadline,
    senderScriptPublicKey: scriptPublicKeyOf(d.senderAddress),
  };
}

