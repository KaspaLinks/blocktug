// Block Hunt (ADR 0042): every block the node reports flies across the field as a target.
// The path comes from the block hash, so the same block flies the same way for every player.
// A tap is a shot and a transaction; a hit counts once the shot is in a block, like in the Shooting Gallery.
import { percentile } from '../lib/format';
import { pullStatus, type RoundWindow } from './scoring';
import type { PullRecord, Shot } from './sprintRound';

export const HUNT_W = 720;
export const HUNT_H = 480;
/** Field units: targets fly between these heights, the gun sits below */
const TOP = 64;
const BOTTOM = 360;
/** Seconds an ordinary target needs to cross the field */
export const FLIGHT_S = 3.2;
/** Edge length of a target in field units */
export const TARGET_SIZE = 36;
/** A tap this close around a target still hits (fingers are wider than a mouse pointer) */
const HIT_SLACK = 8;

export const HUNT_POINTS = { block: 1, own: 3, golden: 10 } as const;
export type HuntKind = keyof typeof HUNT_POINTS;

export interface HuntTarget {
  id: number;
  hash: string;
  kind: HuntKind;
  /** Game time when the block arrived, seconds */
  born: number;
  duration: number;
  size: number;
  y0: number;
  amp: number;
  freq: number;
  phase: number;
  /** Game time of the hit, null while it flies */
  hitAt: number | null;
}

/** A hash starting with `00`: about one block in 256 */
export function isGolden(hash: string): boolean {
  return hash.toLowerCase().startsWith('00');
}

/** Byte i of the hash (0–255); 0 for a short or broken hash */
function byteAt(hash: string, i: number): number {
  const v = Number.parseInt(hash.slice(i * 2, i * 2 + 2), 16);
  return Number.isFinite(v) ? v : 0;
}

/** The target of a block: kind and path follow from the hash alone. */
export function targetFromBlock(id: number, hash: string, born: number, own: boolean): HuntTarget {
  const kind: HuntKind = isGolden(hash) ? 'golden' : own ? 'own' : 'block';
  const speed = 0.8 + (byteAt(hash, 3) / 255) * 0.45;
  return {
    id,
    hash: hash.toLowerCase(),
    kind,
    born,
    // golden blocks are a little faster and smaller
    duration: FLIGHT_S / (kind === 'golden' ? speed * 1.25 : speed),
    size: kind === 'golden' ? TARGET_SIZE - 8 : kind === 'own' ? TARGET_SIZE + 4 : TARGET_SIZE,
    y0: TOP + (byteAt(hash, 2) / 255) * (BOTTOM - TOP),
    amp: 6 + (byteAt(hash, 4) / 255) * 34,
    freq: 0.35 + (byteAt(hash, 5) / 255) * 0.9,
    phase: (byteAt(hash, 6) / 255) * Math.PI * 2,
    hitAt: null,
  };
}

/** Centre of the target at game time `time`, null before it arrives or after it left. */
export function targetPos(t: HuntTarget, time: number): { x: number; y: number } | null {
  const age = time - t.born;
  if (age < 0 || age > t.duration) return null;
  const travel = HUNT_W + t.size * 2;
  const x = HUNT_W + t.size - (age / t.duration) * travel;
  const y = Math.max(TOP - 20, Math.min(BOTTOM + 20, t.y0 + t.amp * Math.sin(age * t.freq * Math.PI * 2 + t.phase)));
  return { x, y };
}

/** The targets in flight. Blocks come in, get hit or fly off the left edge. */
export class HuntField {
  readonly targets: HuntTarget[] = [];
  private nextId = 1;

  add(hash: string, born: number, own: boolean): HuntTarget {
    const t = targetFromBlock(this.nextId++, hash, born, own);
    this.targets.push(t);
    return t;
  }

  /** Drop targets that left the field some time ago (hit ones stay a moment for the effect). */
  prune(time: number): void {
    for (let i = this.targets.length - 1; i >= 0; i--) {
      const t = this.targets[i]!;
      const gone = t.hitAt !== null ? time - t.hitAt > 1.2 : time - t.born > t.duration + 0.5;
      if (gone) this.targets.splice(i, 1);
    }
  }

  /** The target under (x, y) at `time`; the youngest one on top wins. Targets already hit do not count. */
  hitTest(x: number, y: number, time: number): HuntTarget | null {
    for (let i = this.targets.length - 1; i >= 0; i--) {
      const t = this.targets[i]!;
      if (t.hitAt !== null) continue;
      const p = targetPos(t, time);
      if (!p) continue;
      const half = t.size / 2 + HIT_SLACK;
      if (Math.abs(x - p.x) <= half && Math.abs(y - p.y) <= half) return t;
    }
    return null;
  }
}

/**
 * A block is the player's own target when it holds one of their hits. Misses do not count,
 * or shooting wildly would turn almost every block into a bonus target.
 */
export function holdsOwnHit(blockTxIds: readonly string[], pulls: readonly PullRecord[]): boolean {
  if (!blockTxIds.length) return false;
  const ids = new Set(blockTxIds);
  return pulls.some((p) => p.shot?.hunt !== undefined && ids.has(p.txId));
}

/** The shot for a tap: the target is claimed right away, the points count once the shot is in a block. */
export function huntShot(target: HuntTarget | null, x: number, y: number, time: number): Shot {
  return {
    points: target ? HUNT_POINTS[target.kind] : 0,
    target: target?.id ?? null,
    ring: null,
    row: null,
    x,
    y,
    t: time,
    ...(target ? { hunt: { hash: target.hash, kind: target.kind } } : { huntMiss: true as const }),
  };
}

export interface BlockHuntScore {
  points: number;
  hits: number;
  golden: number;
  own: number;
  /** all shots, rejected ones included */
  shots: number;
  /** shots in a block within the round or its grace period */
  counted: number;
  failed: number;
  accuracy: number;
  blockTimeP50: number | null;
}

/** Like the Shooting Gallery: only shots that are in a block in time count (ADR 0012, 0042). */
export function scoreBlockHunt(pulls: readonly PullRecord[], w: RoundWindow): BlockHuntScore {
  let points = 0;
  let hits = 0;
  let golden = 0;
  let own = 0;
  let counted = 0;
  let failed = 0;
  const times: number[] = [];
  for (const p of pulls) {
    const status = pullStatus(p, w);
    if (status === 'failed') failed++;
    if (p.confirmedAt !== undefined) times.push(p.confirmedAt - p.sentAt);
    if (status !== 'counted' && status !== 'grace') continue;
    counted++;
    const s = p.shot;
    if (s && s.points > 0) {
      points += s.points;
      hits++;
      if (s.hunt?.kind === 'golden') golden++;
      if (s.hunt?.kind === 'own') own++;
    }
  }
  return {
    points,
    hits,
    golden,
    own,
    shots: pulls.length,
    counted,
    failed,
    accuracy: counted ? hits / counted : 0,
    blockTimeP50: percentile(times, 50),
  };
}
