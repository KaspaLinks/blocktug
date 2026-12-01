// Shooting Gallery (ADR 0020): field, hits and scoring. The leaderboard lives in `localBoard`.
// Everything here is pure calculation without the DOM so it can be tested. Drawing happens in `ui/galleryView`.
import { percentile } from '../lib/format';
import { pullStatus, type RoundWindow } from './scoring';
import type { PullRecord, Shot } from './sprintRound';

/** Logical size of the field. The view scales it; the aspect ratio stays the same for everyone. */
export const FIELD_W = 720;
export const FIELD_H = 480;
/** Points per ring, from the centre outwards */
export const RING_POINTS = [10, 8, 6, 4, 2] as const;
/** A target hit and confirmed stays flipped over this long, then it stands up again. */
export const DOWN_S = 1.6;
/** How far back a hit may look (seconds): mouse and touch have different delays. */
export const AIM_LOOKBACK_S = { mouse: 0.05, touch: 0.1 } as const;
/** Step size when looking back: half a frame at 60 Hz */
const AIM_STEP_S = 1 / 120;

export interface RowSpec {
  /** Centre of the targets */
  y: number;
  /** Radius of the target */
  r: number;
  /** Field units per second, negative to the left */
  speed: number;
  /** Points multiplier: small and fast at the top, large and slow at the bottom */
  mult: number;
  count: number;
  /** ADR 0036: how far (field units) a target moves up its pole, and at what period (seconds) */
  lift: number;
  liftPeriod: number;
}

export const ROWS: readonly RowSpec[] = [
  { y: 150, r: 24, speed: 205, mult: 3, count: 5, lift: 26, liftPeriod: 1.9 },
  { y: 252, r: 32, speed: -145, mult: 2, count: 4, lift: 30, liftPeriod: 2.6 },
  { y: 348, r: 40, speed: 95, mult: 1, count: 3, lift: 34, liftPeriod: 3.3 },
];

export interface Target {
  id: number;
  row: number;
  /** Starting offset on the belt */
  phase: number;
  /** Starting offset of the up-and-down (radians), so the targets of a row stand at different heights */
  liftPhase: number;
  /** Game time of the hit that is still waiting for the block. Until then no further shot counts on this target. */
  claimedAt: number | null;
  /** Game time at which the hit was in a block: the target flips over. */
  downAt: number | null;
}

export interface Aim {
  target: Target;
  ring: number;
  points: number;
  /** Point of impact relative to the target centre */
  dx: number;
  dy: number;
}

/** Small deterministic random generator (mulberry32), so a field built from the same number always looks the same. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const margin = (row: RowSpec) => row.r + 12;
const loopLength = (row: RowSpec) => FIELD_W + 2 * margin(row);

export class GalleryField {
  readonly targets: Target[] = [];

  constructor(seed: number) {
    const rand = seededRandom(seed);
    let id = 0;
    ROWS.forEach((row, r) => {
      const spacing = loopLength(row) / row.count;
      for (let i = 0; i < row.count; i++) {
        const phase = i * spacing + rand() * spacing * 0.35;
        this.targets.push({ id: id++, row: r, phase, liftPhase: rand() * Math.PI * 2, claimedAt: null, downAt: null });
      }
    });
  }

  spec(t: Target): RowSpec {
    return ROWS[t.row] as RowSpec;
  }

  /**
   * Centre of the target at game time `time` (seconds). The targets run around on a belt and meanwhile move
   * slowly up and down on their pole, each at its own pace (ADR 0036). The lowest point is the row.
   */
  position(t: Target, time: number): { x: number; y: number } {
    const row = this.spec(t);
    const len = loopLength(row);
    const raw = (t.phase + row.speed * time) % len;
    const up = row.lift * (0.5 - 0.5 * Math.cos((2 * Math.PI * time) / row.liftPeriod + t.liftPhase));
    return { x: ((raw + len) % len) - margin(row), y: row.y - up };
  }

  /** Flipped targets stand up again after `DOWN_S`, with a fresh face. */
  refresh(time: number): void {
    for (const t of this.targets) {
      if (t.downAt !== null && time >= t.downAt + DOWN_S) {
        t.downAt = null;
        t.claimedAt = null;
      }
    }
  }

  /** Is the target standing and free, i.e. can a shot hit it? */
  open(t: Target): boolean {
    return t.claimedAt === null && t.downAt === null;
  }

  /** What does a shot at (x, y) at time `time` hit? Rings count 10, 8, 6, 4, 2, times the row's multiplier. */
  aim(x: number, y: number, time: number): Aim | null {
    this.refresh(time);
    let best: Aim | null = null;
    let bestDist = Infinity;
    for (const t of this.targets) {
      if (!this.open(t)) continue;
      const row = this.spec(t);
      const c = this.position(t, time);
      const dx = x - c.x;
      const dy = y - c.y;
      const dist = Math.hypot(dx, dy);
      if (dist > row.r || dist >= bestDist) continue;
      const ring = Math.min(RING_POINTS.length - 1, Math.floor(dist / (row.r / RING_POINTS.length)));
      best = { target: t, ring, points: (RING_POINTS[ring] as number) * row.mult, dx, dy };
      bestDist = dist;
    }
    return best;
  }

  /**
   * The hit as the player saw it: between the frame on the screen and the click in the code there is
   * display and input delay (up to about 100 ms on phones). In 50 ms the top row already moves two rings further.
   * That is why the best hit in the period `time - lookback` to `time` counts.
   */
  aimSeen(x: number, y: number, time: number, lookback: number): Aim | null {
    let best: Aim | null = null;
    let bestDist = Infinity;
    for (let back = 0; back <= lookback + 1e-9; back += AIM_STEP_S) {
      const a = this.aim(x, y, time - back);
      if (!a) continue;
      const dist = Math.hypot(a.dx, a.dy);
      if (dist < bestDist) {
        best = a;
        bestDist = dist;
      }
    }
    return best;
  }

  /** Is there a target at (x, y) that is already hit and waiting for the block? Then another shot does not count. */
  takenAt(x: number, y: number, time: number, lookback = 0): Target | null {
    for (const t of this.targets) {
      if (t.claimedAt === null || t.downAt !== null) continue;
      const row = this.spec(t);
      for (let back = 0; back <= lookback + 1e-9; back += AIM_STEP_S) {
        const c = this.position(t, time - back);
        if (Math.hypot(x - c.x, y - c.y) <= row.r) return t;
      }
    }
    return null;
  }

  /** A hit is waiting for the block: the target belongs to this shot. */
  claim(id: number, time: number): void {
    const t = this.targets[id];
    if (t) t.claimedAt = time;
  }

  /** The shot did not get into a block (rejected): the target is free again. */
  release(id: number): void {
    const t = this.targets[id];
    if (t && t.downAt === null) t.claimedAt = null;
  }

  /** The hit is in a block: the target flips over. */
  knock(id: number, time: number): void {
    const t = this.targets[id];
    if (t && t.downAt === null) t.downAt = time;
  }
}

/** Builds the shot for the round from what the click hit. */
export function shotFrom(aim: Aim | null, x: number, y: number, time: number): Shot {
  if (!aim) return { points: 0, target: null, ring: null, row: null, x, y, t: time };
  return { points: aim.points, target: aim.target.id, ring: aim.ring, row: aim.target.row, x: aim.dx, y: aim.dy, t: time };
}

export interface GalleryScore {
  /** Points of all shots that were in a block by the end of the grace period */
  points: number;
  /** of which hits and hits in the centre */
  hits: number;
  bullseyes: number;
  /** shots fired (transactions built) */
  shots: number;
  /** in a block during the round */
  counted: number;
  failed: number;
  /** Hits per scored shot, 0 to 1 */
  accuracy: number;
  /** Confirmation time (sent → in a block), median in ms */
  blockTimeP50: number | null;
}

export function scoreGallery(pulls: readonly PullRecord[], w: RoundWindow): GalleryScore {
  let points = 0;
  let hits = 0;
  let bullseyes = 0;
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
      if (s.ring === 0) bullseyes++;
    }
  }
  return {
    points,
    hits,
    bullseyes,
    shots: pulls.length,
    counted,
    failed,
    accuracy: counted ? hits / counted : 0,
    blockTimeP50: percentile(times, 50),
  };
}
