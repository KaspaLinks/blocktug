import { describe, expect, it } from 'vitest';
import { LanePool } from '../src/game/lanes';
import type { Utxo } from '../src/wallet/sessionWallet';

const FEE = 164_600n;
const utxo = (i: number, amount = 110_000_000n): Utxo => ({ txId: `${i}`.padStart(64, '0'), index: 0, amount, blockDaaScore: 1n });

describe('Lanes (ADR 0013)', () => {
  it('hands out pulls round-robin', () => {
    const pool = new LanePool([utxo(0), utxo(1), utxo(2)], 3);
    const order = Array.from({ length: 6 }, () => {
      const lane = pool.next(FEE)!;
      lane.inflight++;
      return lane.index;
    });
    expect(order).toEqual([0, 1, 2, 0, 1, 2]);
  });

  it('keeps to the chain depth', () => {
    const pool = new LanePool([utxo(0)], 3);
    for (let i = 0; i < 3; i++) pool.next(FEE)!.inflight++;
    expect(pool.next(FEE)).toBeNull();
    pool.lanes[0]!.inflight--;
    expect(pool.next(FEE)?.index).toBe(0);
  });

  it('skips dead and used-up lanes', () => {
    const pool = new LanePool([utxo(0), utxo(1, 20_100_000n), utxo(2)], 3);
    pool.lanes[2]!.dead = true;
    expect(pool.next(FEE)?.index).toBe(0);
    expect(pool.next(FEE)?.index).toBe(0);
    expect(pool.usable(FEE)).toBe(2);
  });

  it('estimates the remaining pulls', () => {
    const pool = new LanePool([utxo(0, 20_000_000n + 10n * FEE)], 3);
    expect(pool.remainingPulls(FEE)).toBe(10);
  });
});
