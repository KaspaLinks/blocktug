import { describe, expect, it } from 'vitest';
import { LANE_COUNT } from '../src/config';
import { findSplitLanes } from '../src/game/game';
import type { Utxo } from '../src/wallet/sessionWallet';

const lane = (txId: string, index: number, blockDaaScore = 5n): Utxo => ({ txId, index, amount: 110_000_000n, blockDaaScore });

describe('Recognising the lanes of an earlier split', () => {
  it('finds 9 confirmed lanes of the same transaction, even next to other coins', () => {
    const split = Array.from({ length: LANE_COUNT }, (_, i) => lane('a'.repeat(64), i));
    const found = findSplitLanes([lane('b'.repeat(64), 0), ...[...split].reverse()]);
    expect(found?.map((u) => u.index)).toEqual([...Array(LANE_COUNT).keys()]);
  });

  it('takes nothing while a lane is missing or not in a block yet', () => {
    const split = Array.from({ length: LANE_COUNT }, (_, i) => lane('a'.repeat(64), i));
    expect(findSplitLanes(split.slice(1))).toBeNull();
    expect(findSplitLanes(split.map((u, i) => (i === 3 ? { ...u, blockDaaScore: 0n } : u)))).toBeNull();
    expect(findSplitLanes([lane('c'.repeat(64), 0)])).toBeNull();
  });
});
