import { describe, expect, it } from 'vitest';
import { AIM_LOOKBACK_S, DOWN_S, FIELD_W, GalleryField, ROWS, scoreGallery, shotFrom } from '../src/game/gallery';
import { roundWindow } from '../src/game/scoring';
import type { PullRecord, Shot } from '../src/game/sprintRound';
import { shotPayload } from '../src/config';

describe('Shooting Gallery field', () => {
  it('is built the same from the same number and lets the targets run in a loop', () => {
    const a = new GalleryField(42);
    const b = new GalleryField(42);
    expect(a.targets.map((t) => t.phase)).toEqual(b.targets.map((t) => t.phase));
    expect(a.targets).toHaveLength(ROWS.reduce((n, r) => n + r.count, 0));
    const t = a.targets[0]!;
    const row = ROWS[t.row]!;
    const loop = (FIELD_W + 2 * (row.r + 12)) / Math.abs(row.speed);
    expect(a.position(t, 1.5).x).toBeCloseTo(a.position(t, 1.5 + loop).x, 6);
  });

  it('moves the targets up and down at different heights, the same for the same number (ADR 0036)', () => {
    const a = new GalleryField(42);
    const b = new GalleryField(42);
    for (const time of [0, 0.7, 1.9, 5.3]) {
      expect(a.targets.map((t) => a.position(t, time).y)).toEqual(b.targets.map((t) => b.position(t, time).y));
      for (const t of a.targets) {
        const row = ROWS[t.row]!;
        const y = a.position(t, time).y;
        expect(y).toBeLessThanOrEqual(row.y + 1e-9);
        expect(y).toBeGreaterThanOrEqual(row.y - row.lift - 1e-9);
      }
    }
    const top = a.targets.filter((t) => t.row === 0).map((t) => Math.round(a.position(t, 1).y));
    expect(new Set(top).size).toBeGreaterThan(1);
    // after a full period back at the same height
    const t = a.targets[0]!;
    expect(a.position(t, 0.4).y).toBeCloseTo(a.position(t, 0.4 + ROWS[t.row]!.liftPeriod).y, 6);
  });

  it('gives 10 points times the multiplier in the centre, 2 at the edge, nothing beside it', () => {
    const field = new GalleryField(7);
    const t = field.targets.find((x) => ROWS[x.row]!.mult === 3)!;
    const r = ROWS[t.row]!.r;
    const c = field.position(t, 2);
    expect(field.aim(c.x, c.y, 2)).toMatchObject({ ring: 0, points: 30 });
    expect(field.aim(c.x + r * 0.95, c.y, 2)).toMatchObject({ ring: 4, points: 6 });
    expect(field.aim(c.x + r * 0.5, c.y, 2)).toMatchObject({ ring: 2, points: 18 });
    expect(field.aim(c.x, c.y + r + 1, 2)).toBeNull();
  });

  it('lets a target be hit only once until it has flipped over and stood up again', () => {
    const field = new GalleryField(7);
    const t = field.targets[field.targets.length - 1]!;
    const at = (time: number) => field.position(t, time);
    let c = at(1);
    expect(field.aim(c.x, c.y, 1)?.target.id).toBe(t.id);
    field.claim(t.id, 1);
    expect(field.aim(c.x, c.y, 1)).toBeNull(); // waiting for the block
    field.release(t.id); // rejected: free again
    expect(field.aim(c.x, c.y, 1)?.target.id).toBe(t.id);
    field.claim(t.id, 1);
    field.knock(t.id, 1.4); // in a block: flipped over
    c = at(1.4 + DOWN_S - 0.1);
    expect(field.aim(c.x, c.y, 1.4 + DOWN_S - 0.1)).toBeNull();
    c = at(1.4 + DOWN_S + 0.1);
    expect(field.aim(c.x, c.y, 1.4 + DOWN_S + 0.1)?.target.id).toBe(t.id);
  });

  it('scores what was visible at the click, not where the target was when the click was processed', () => {
    const field = new GalleryField(7);
    const t = field.targets.find((x) => ROWS[x.row]!.mult === 3)!; // top row, 205 units per second
    const seen = field.position(t, 2); // centre on the frame the player saw
    const late = 2 + 0.06; // the touch reaches the code 60 ms later
    // without compensation: two rings further out
    expect(field.aim(seen.x, seen.y, late)).toMatchObject({ ring: 2 });
    // with compensation: the centre
    expect(field.aimSeen(seen.x, seen.y, late, AIM_LOOKBACK_S.touch)).toMatchObject({ target: { id: t.id }, ring: 0, points: 30 });
    // seen at the trailing edge, a miss without compensation
    const r = ROWS[t.row]!.r;
    const back = { x: seen.x - Math.sign(ROWS[t.row]!.speed) * r * 0.9, y: seen.y };
    expect(field.aim(back.x, back.y, late)).toBeNull();
    expect(field.aimSeen(back.x, back.y, late, AIM_LOOKBACK_S.touch)?.target.id).toBe(t.id);
    // further back than the compensation reaches does not count
    expect(field.aimSeen(seen.x, seen.y, 2 + 0.5, AIM_LOOKBACK_S.touch)?.target.id).not.toBe(t.id);
  });

  it('detects a shot at a target that is already hit', () => {
    const field = new GalleryField(7);
    const t = field.targets[field.targets.length - 1]!;
    const c = field.position(t, 1);
    expect(field.takenAt(c.x, c.y, 1)).toBeNull();
    field.claim(t.id, 1);
    expect(field.aimSeen(c.x, c.y, 1, AIM_LOOKBACK_S.mouse)).toBeNull();
    expect(field.takenAt(c.x, c.y, 1)?.id).toBe(t.id);
    field.knock(t.id, 1.2); // flipped over: no target left to hit
    expect(field.takenAt(c.x, c.y, 1.2)).toBeNull();
  });

  it('writes the points into the payload with two digits', () => {
    expect(shotPayload(30)).toBe('kasgames:shot:30');
    expect(shotPayload(4)).toBe('kasgames:shot:04');
    expect(shotPayload(0)).toBe('kasgames:shot:00');
  });
});

describe('Shooting Gallery scoring', () => {
  const w = roundWindow(1000n);
  const shot = (points: number, ring: number | null = points ? 1 : null): Shot => ({ points, target: points ? 1 : null, ring, row: 0, x: 0, y: 0, t: 0 });
  const pull = (s: Shot, extra: Partial<PullRecord> = {}): PullRecord => ({ txId: Math.random().toString(16), lane: 0, sentAt: 0, shot: s, ...extra });

  it('only counts points whose shot is in a block by the end of the grace period', () => {
    const score = scoreGallery(
      [
        pull(shot(30, 0), { blockDaa: 1010n, confirmedAt: 400 }),
        pull(shot(16), { blockDaa: 1310n, confirmedAt: 900 }), // grace period
        pull(shot(0), { blockDaa: 1011n, confirmedAt: 300 }), // miss
        pull(shot(20), { blockDaa: 1325n, confirmedAt: 2000 }), // too late
        pull(shot(24), { error: 'rejected' }),
        pull(shot(12)), // never in a block
      ],
      w,
    );
    expect(score).toMatchObject({ points: 46, hits: 2, bullseyes: 1, shots: 6, counted: 3, failed: 1 });
    expect(score.accuracy).toBeCloseTo(2 / 3);
    expect(score.blockTimeP50).toBe(900);
  });

  it('takes the target, ring and points hit at the click into the shot', () => {
    const field = new GalleryField(3);
    const t = field.targets[0]!;
    const c = field.position(t, 0.5);
    const s = shotFrom(field.aim(c.x + 2, c.y - 1, 0.5), c.x + 2, c.y - 1, 0.5);
    expect(s).toMatchObject({ target: t.id, ring: 0, row: t.row, x: 2, y: -1, t: 0.5 });
    expect(shotFrom(null, 10, 20, 1)).toEqual({ points: 0, target: null, ring: null, row: null, x: 10, y: 20, t: 1 });
  });
});
