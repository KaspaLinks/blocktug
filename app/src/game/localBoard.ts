// Leaderboard in the browser (glossary, ADR 0020, 0023): top 10 per game and network, with player names.
// The global leaderboard comes with ADR 0007.
import { NETWORK } from '../config';

export const TOP_SIZE = 10;

export interface BoardEntry {
  /** Player name; empty for entries from before player names existed */
  name: string;
  /** Point in time (ms since 1970) */
  at: number;
}

/** Tug of War: pulls in a sprint */
export interface TugEntry extends BoardEntry {
  pulls: number;
}

/** Shooting Gallery: points of a round */
export interface GalleryEntry extends BoardEntry {
  points: number;
  hits: number;
  shots: number;
  accuracy: number;
}

export interface BoardSpec<T extends BoardEntry> {
  key(network: string): string;
  parse(value: unknown): T | null;
  score(entry: T): number;
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const record = (v: unknown): Record<string, unknown> | null => (typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : null);
const nameOf = (v: unknown): string => (typeof v === 'string' ? v : '');

export const TUG_BOARD: BoardSpec<TugEntry> = {
  key: (network) => `blocktug-tug-top-${network}`,
  parse(value) {
    const o = record(value);
    return o && finite(o.pulls) && finite(o.at) ? { name: nameOf(o.name), pulls: o.pulls, at: o.at } : null;
  },
  score: (e) => e.pulls,
};

/** Same key as before player names existed, so old entries are kept. */
export const GALLERY_BOARD: BoardSpec<GalleryEntry> = {
  key: (network) => `blocktug-gallery-top-${network}`,
  parse(value) {
    const o = record(value);
    if (!o || !['points', 'hits', 'shots', 'accuracy', 'at'].every((k) => finite(o[k]))) return null;
    return { name: nameOf(o.name), points: o.points as number, hits: o.hits as number, shots: o.shots as number, accuracy: o.accuracy as number, at: o.at as number };
  },
  score: (e) => e.points,
};

/** Block Hunt (ADR 0042): points of a round */
export interface BlockHuntEntry extends BoardEntry {
  points: number;
  hits: number;
  golden: number;
}

export const BLOCKHUNT_BOARD: BoardSpec<BlockHuntEntry> = {
  key: (network) => `blocktug-blockhunt-top-${network}`,
  parse(value) {
    const o = record(value);
    return o && finite(o.points) && finite(o.hits) && finite(o.golden) && finite(o.at)
      ? { name: nameOf(o.name), points: o.points, hits: o.hits, golden: o.golden, at: o.at }
      : null;
  },
  score: (e) => e.points,
};

/** Reflex (ADR 0041): average reaction over ten tries, false starts and misses count 1,000 ms */
export interface ReflexEntry extends BoardEntry {
  avgMs: number;
  bestMs: number;
}

/** Lower is better, so the score is the negative average. */
export const REFLEX_BOARD: BoardSpec<ReflexEntry> = {
  key: (network) => `blocktug-reflex-top-${network}`,
  parse(value) {
    const o = record(value);
    return o && finite(o.avgMs) && finite(o.bestMs) && finite(o.at) ? { name: nameOf(o.name), avgMs: o.avgMs, bestMs: o.bestMs, at: o.at } : null;
  },
  score: (e) => -e.avgMs,
};

/** Best first; on a tie the older round comes first. */
function top<T extends BoardEntry>(spec: BoardSpec<T>, list: T[]): T[] {
  return [...list].sort((a, b) => spec.score(b) - spec.score(a) || a.at - b.at).slice(0, TOP_SIZE);
}

function save<T extends BoardEntry>(spec: BoardSpec<T>, list: T[], network: string): void {
  try {
    localStorage.setItem(spec.key(network), JSON.stringify(list));
  } catch {
    // Storage not available: the round still counts, just without an entry
  }
}

export function loadBoard<T extends BoardEntry>(spec: BoardSpec<T>, network: string = NETWORK): T[] {
  try {
    const raw = localStorage.getItem(spec.key(network));
    const list: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(list)) return [];
    return top(spec, list.map((v) => spec.parse(v)).filter((e): e is T => e !== null));
  } catch {
    return [];
  }
}

export interface BoardRecord<T extends BoardEntry> {
  /** Place on the list (from 1), null if not among the best 10 */
  rank: number | null;
  top: T[];
}

/** Adds a round if it makes it into the best 10. */
export function recordBoard<T extends BoardEntry>(spec: BoardSpec<T>, entry: T, network: string = NETWORK): BoardRecord<T> {
  const list = top(spec, [...loadBoard(spec, network), entry]);
  const index = list.indexOf(entry);
  if (index >= 0) save(spec, list, network);
  return { rank: index >= 0 ? index + 1 : null, top: list };
}

/** ADR 0023: entries without a name (from before player names existed) are taken over by the first name on this device. */
export function claimUnnamed<T extends BoardEntry>(spec: BoardSpec<T>, name: string, network: string = NETWORK): T[] {
  const list = loadBoard(spec, network);
  const unnamed = list.filter((e) => !e.name);
  if (unnamed.length) save(spec, list.map((e) => (e.name ? e : { ...e, name })), network);
  return unnamed;
}
