import { describe, expect, it } from 'vitest';
import { liveCount, roundProgress, roundWindow, ropeTarget, scoreRound, type PullTrace } from '../src/game/scoring';

const w = roundWindow(1000n);
const confirmed = (blockDaa: bigint, ms = 600): PullTrace => ({ sentAt: 0, submittedAt: 20, confirmedAt: ms, blockDaa });

describe('Scoring per ADR 0012', () => {
  it('window: 300 DAA scores of round, 20 of grace period', () => {
    expect(w).toEqual({ start: 1000n, end: 1300n, graceEnd: 1320n });
  });

  it('counts every confirmed pull, including several in the same DAA score', () => {
    const pulls = Array.from({ length: 9 }, () => confirmed(1005n));
    expect(scoreRound(pulls, w).counted).toBe(9);
  });

  it('counts the grace period and reports it separately', () => {
    const s = scoreRound([confirmed(1299n), confirmed(1300n), confirmed(1319n)], w);
    expect(s.counted).toBe(3);
    expect(s.inGrace).toBe(2);
  });

  it('counts nothing before the start and from the end of the grace period', () => {
    const s = scoreRound([confirmed(999n), confirmed(1320n), confirmed(1500n)], w);
    expect(s.counted).toBe(0);
    expect(s.outsideWindow).toBe(3);
  });

  it('caps at 300 pulls', () => {
    const pulls = Array.from({ length: 350 }, (_, i) => confirmed(1000n + BigInt(i % 320)));
    const s = scoreRound(pulls, w);
    expect(s.inWindow).toBe(350);
    expect(s.counted).toBe(300);
    expect(liveCount(pulls, w)).toBe(300);
  });

  it('tells rejected and never confirmed pulls apart', () => {
    const s = scoreRound([{ sentAt: 0, error: 'rejected' }, { sentAt: 0, submittedAt: 10 }, confirmed(1001n, 700)], w);
    expect(s).toMatchObject({ sent: 3, failed: 1, unconfirmed: 1, counted: 1, blockTimeP50: 700 });
  });

  it('progress and rope', () => {
    expect(roundProgress(900n, w)).toBe(0);
    expect(roundProgress(1150n, w)).toBe(0.5);
    expect(roundProgress(1400n, w)).toBe(1);
    expect(ropeTarget(10, 10)).toBe(0);
    expect(ropeTarget(2, 0)).toBe(0.1); // start: minimum denominator
    expect(ropeTarget(78, 42)).toBeCloseTo(0.6); // demo round after 10 s: not at the stop yet
    expect(ropeTarget(300, 100)).toBe(1); // a threefold lead reaches the line
    expect(ropeTarget(195, 300)).toBeCloseTo(-0.425);
    expect(ropeTarget(0, 500)).toBe(-1);
  });
});
