import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BlockNotice, ChainWatcher, UtxoNotice } from '../src/chain/chainWatcher';
import { LanePool } from '../src/game/lanes';
import { SprintRound } from '../src/game/sprintRound';
import { SessionWallet, type Utxo } from '../src/wallet/sessionWallet';
import { loadSdkForTests } from './sdk';

/** Simulated chain: DAA score and blocks by hand; submit remembers the transactions. */
class FakeChain {
  daa = 10_000n;
  submitted: string[] = [];
  failNext = 0;
  /** The node rejects these submissions (counted from 1). */
  failOn = new Set<number>();
  private submits = 0;
  private l = { block: new Set<(b: BlockNotice) => void>(), daa: new Set<(d: bigint) => void>(), utxos: new Set<(u: UtxoNotice) => void>() };
  on(event: 'block' | 'daa' | 'utxos', cb: (v: never) => void) {
    const set = this.l[event] as Set<(v: never) => void>;
    set.add(cb);
    return () => set.delete(cb);
  }
  async submit(tx: { id: string }) {
    this.submits++;
    if (this.failOn.has(this.submits)) throw new Error('rejected');
    if (this.failNext > 0) {
      this.failNext--;
      throw new Error('rejected');
    }
    this.submitted.push(tx.id);
    return tx.id;
  }
  setDaa(d: bigint) {
    this.daa = d;
    for (const cb of this.l.daa) cb(d);
  }
  block(txIds: string[], daaScore = this.daa, hash?: string) {
    for (const cb of this.l.block) cb({ daaScore, hash, txIds, receivedAt: performance.now() });
  }
}

let wallet: SessionWallet;
const lanes = (n = 9): Utxo[] => Array.from({ length: n }, (_, i) => ({ txId: `${i}`.padStart(64, 'c'), index: 0, amount: 110_000_000n, blockDaaScore: 1n }));

beforeAll(() => {
  loadSdkForTests();
  wallet = new SessionWallet('44'.repeat(32));
});
beforeEach(() => vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'performance'] }));
afterEach(() => vi.useRealTimers());

function setup(n = 9) {
  const chain = new FakeChain();
  const pool = new LanePool(lanes(n), 3);
  const round = new SprintRound(chain as unknown as ChainWatcher, wallet, pool, 164_800n);
  return { chain, pool, round };
}

describe('Sprint round', () => {
  it('starts after the countdown by DAA score, not by the clock', () => {
    const { chain, round } = setup();
    expect(round.window.start).toBe(10_030n);
    expect(round.input()).toBe('ignored');
    vi.advanceTimersByTime(10_000);
    expect(round.phase).toBe('countdown');
    chain.setDaa(10_030n);
    expect(round.phase).toBe('running');
  });

  it('keeps counting between DAA notifications without jumping back or ending the round early', () => {
    const { chain, round } = setup();
    expect(round.stats(chain.daa, 10).countdownSeconds).toBe(3);
    vi.advanceTimersByTime(1000);
    expect(round.stats(chain.daa, 10).countdownSeconds).toBe(2);
    chain.setDaa(10_031n);
    expect(round.stats(chain.daa, 10).secondsLeft).toBe(30);
    vi.advanceTimersByTime(1000);
    expect(round.stats(chain.daa, 10).secondsLeft).toBe(29);
    chain.setDaa(10_032n);
    expect(round.stats(chain.daa, 9.9).secondsLeft).toBe(29);
    chain.setDaa(round.window.end - 1n);
    vi.advanceTimersByTime(1200);
    expect(round.stats(chain.daa, 10).secondsLeft).toBe(1);
    expect(round.phase).toBe('running');
    chain.setDaa(round.window.end);
    expect(round.stats(chain.daa, 10).secondsLeft).toBe(0);
    expect(round.phase).toBe('grace');
    round.abort();
  });

  it('sends at most one pull per 100 ms and buffers at most 3 inputs', async () => {
    const { chain, round } = setup();
    chain.setDaa(10_030n);
    expect(round.input()).toBe('sent');
    expect(round.input()).toBe('queued');
    expect(round.input()).toBe('queued');
    expect(round.input()).toBe('queued');
    expect(round.input()).toBe('full');
    expect(round.dropped).toBe(1);
    vi.advanceTimersByTime(99);
    expect(round.stats(chain.daa, 10).sent).toBe(1);
    vi.advanceTimersByTime(400);
    expect(round.stats(chain.daa, 10).sent).toBe(4);
    await vi.runOnlyPendingTimersAsync();
    expect(chain.submitted).toHaveLength(4);
  });

  it('sends a waiting pull exactly after 100 ms, not only at the next tick', () => {
    const { chain, round } = setup();
    chain.setDaa(10_030n);
    vi.advanceTimersByTime(7); // not on the 20 ms tick
    expect(round.input()).toBe('sent');
    vi.advanceTimersByTime(50);
    expect(round.input()).toBe('queued');
    vi.advanceTimersByTime(51); // 101 ms after the first pull, before the next tick at 120 ms
    expect(round.stats(chain.daa, 10).sent).toBe(2);
  });

  it('waits for the next block when the chain depth is full', () => {
    const { chain, round } = setup(1);
    chain.setDaa(10_030n);
    for (let i = 0; i < 3; i++) {
      round.input();
      vi.advanceTimersByTime(100);
    }
    expect(round.input()).toBe('queued');
    vi.advanceTimersByTime(500);
    expect(round.stats(chain.daa, 10).sent).toBe(3);
    chain.block([round.pulls[0]!.txId]);
    expect(round.stats(chain.daa, 10).sent).toBe(4);
  });

  it('scores blocks in the window including the grace period and ends after the grace period', async () => {
    const { chain, round } = setup();
    chain.setDaa(10_030n);
    round.input();
    vi.advanceTimersByTime(100);
    round.input();
    vi.advanceTimersByTime(100);
    round.input();
    const [a, b, c] = round.pulls.map((p) => p.txId);
    chain.block([a!], 10_031n);
    chain.setDaa(10_330n);
    expect(round.phase).toBe('grace');
    expect(round.input()).toBe('ignored');
    chain.block([b!], 10_340n); // grace period
    chain.block([c!], 10_351n); // too late
    chain.block([a!], 10_032n); // again in a parallel block: counts once
    chain.setDaa(10_360n);
    const result = await round.done;
    expect(result.score).toMatchObject({ counted: 2, inGrace: 1, outsideWindow: 1, sent: 3 });
    expect(result.interrupted).toBe(false);
  });

  it('sends shots in click order with their points in the payload', async () => {
    const { chain, round } = setup();
    const txs: { id: string; payload?: string }[] = [];
    const submit = chain.submit.bind(chain);
    chain.submit = async (tx: { id: string }) => {
      txs.push(tx as { id: string; payload?: string });
      return submit(tx);
    };
    chain.setDaa(10_030n);
    const shot = (points: number) => ({ points, target: points ? 1 : null, ring: points ? 0 : null, row: 0, x: 0, y: 0, t: 0 });
    expect(round.input(shot(30))).toBe('sent');
    expect(round.input(shot(0))).toBe('queued');
    expect(round.input(shot(12))).toBe('queued');
    await vi.advanceTimersByTimeAsync(250);
    expect(round.pulls.map((p) => p.shot?.points)).toEqual([30, 0, 12]);
    expect(round.waitingShots).toHaveLength(0);
    // the transaction itself carries the points: kasgames:shot:30, …:00, …:12 (ADR 0034)
    expect(txs.map((t) => t.payload)).toEqual(['kasgames:shot:30', 'kasgames:shot:00', 'kasgames:shot:12'].map((p) => Buffer.from(p).toString('hex')));
  });

  it('returns every pull with block, hash and number of inputs for the pull log', async () => {
    const { chain, round } = setup();
    chain.failOn.add(2);
    round.input(); // countdown: does not count as an input
    chain.setDaa(10_030n);
    for (let i = 0; i < 6; i++) round.input(); // 1 right away, 3 wait, 2 are dropped
    vi.advanceTimersByTime(300);
    await vi.advanceTimersByTimeAsync(0);
    expect(round.pulls).toHaveLength(4);
    const [a, , c] = round.pulls.map((p) => p.txId);
    chain.block([a!], 10_031n, 'aa'.repeat(32));
    chain.block([c!], 10_031n, 'bb'.repeat(32));
    chain.setDaa(10_360n);
    const result = await round.done;
    expect(result.presses).toBe(6);
    expect(result.startedAt).not.toBeNull();
    expect(result.pulls.map((p) => [p.blockHash ?? null, p.error ?? null])).toEqual([
      ['aa'.repeat(32), null],
      [null, 'rejected'],
      ['bb'.repeat(32), null],
      [null, null],
    ]);
    // later answers from the node no longer change the result
    round.pulls[3]!.error = 'too late';
    expect(result.pulls[3]!.error).toBeUndefined();
  });

  it('resets a lane to the last good output after a rejected pull', async () => {
    const { chain, pool, round } = setup(1);
    const start = pool.lanes[0]!.tip;
    chain.failNext = 1;
    chain.setDaa(10_030n);
    round.input();
    await vi.runOnlyPendingTimersAsync();
    expect(pool.lanes[0]!.tip).toEqual(start);
    expect(pool.lanes[0]!.failures).toBe(1);
    expect(round.stats(chain.daa, 10).failed).toBe(1);
  });

  it('lets a lane keep going from the last accepted pull after a rejection', async () => {
    const { chain, pool, round } = setup(1);
    chain.failOn = new Set([2, 3]); // B rejected, C (child of B) fails along with it
    chain.setDaa(10_030n);
    round.input();
    vi.advanceTimersByTime(100);
    round.input();
    vi.advanceTimersByTime(100);
    round.input();
    await vi.runOnlyPendingTimersAsync();
    const lane = pool.lanes[0]!;
    const [a] = round.pulls;
    expect(round.stats(chain.daa, 10).failed).toBe(2);
    expect(lane.failures).toBe(1);
    expect(lane.dead).toBe(false);
    expect(lane.tip.txId).toBe(a!.txId);
    expect(lane.inflight).toBe(1); // A is accepted, but not in a block yet
    vi.advanceTimersByTime(100);
    expect(round.input()).toBe('sent');
    await vi.runOnlyPendingTimersAsync();
    expect(chain.submitted).toHaveLength(2);
    // The new pull is byte-identical to the rejected B: both attempts stay visible in scoring.
    expect(round.pulls[3]!.txId).toBe(round.pulls[1]!.txId);
    chain.block([round.pulls[3]!.txId], 10_031n);
    const s = round.stats(chain.daa, 10);
    expect(s.counted).toBe(1);
    expect(s.failed).toBe(2);
  });

  it('does not count rejected attempts against the limit of 300', async () => {
    const { chain, round } = setup();
    chain.failNext = 1;
    chain.setDaa(10_030n);
    for (let i = 0; i < 301; i++) {
      round.input();
      await vi.advanceTimersByTimeAsync(100);
      chain.setDaa(10_031n); // the DAA pace keeps running, otherwise the interruption detection kicks in
      chain.block([round.pulls[round.pulls.length - 1]!.txId], 10_031n);
    }
    const s = round.stats(chain.daa, 10);
    expect(s.failed).toBe(1);
    expect(s.sent).toBe(301);
    expect(s.capReached).toBe(true);
    expect(round.input()).toBe('ignored');
  });

  it('lets a lane rest until the next round after three rejections', async () => {
    const { chain, pool, round } = setup(1);
    chain.failNext = 3;
    chain.setDaa(10_030n);
    for (let i = 0; i < 3; i++) {
      expect(round.input()).toBe('sent');
      await vi.runOnlyPendingTimersAsync();
      vi.advanceTimersByTime(100);
    }
    expect(pool.lanes[0]!.failures).toBe(3);
    expect(pool.lanes[0]!.dead).toBe(true);
    expect(round.input()).toBe('queued');
    expect(round.stats(chain.daa, 10).activeLanes).toBe(0);
  });

  it('counts as interrupted when no DAA score arrives for 20 s', async () => {
    const { round } = setup();
    vi.advanceTimersByTime(21_000);
    const result = await round.done;
    expect(result.interrupted).toBe(true);
  });
});
