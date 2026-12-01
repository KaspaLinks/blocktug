// Reflex (ADR 0041) against the simulated chain: ten tries, a false start and a miss
// cost the penalty and send nothing; every valid tap is one transaction that lands in a block.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { CHAIN_DEPTH, LANE_COUNT, reflexPayload } from '../src/config';
import { DemoChain } from '../src/dev/demoChain';
import { LanePool } from '../src/game/lanes';
import { REFLEX_MIN_MS, REFLEX_PENALTY_MS, REFLEX_TRIES, ReflexRound, reflexScore } from '../src/game/reflexRound';
import { sleep } from '../src/lib/format';
import { SessionWallet, generatePrivateKeyHex } from '../src/wallet/sessionWallet';
import { loadSdkForTests } from './sdk';

const FAST = { bps: 100, submitMs: [1, 3] as const, propagationMs: [0, 5] as const };
const TIMING = { delayMs: [20, 40] as const, maxWaitMs: 400, pauseMs: 15, skipAfterMs: 5, settleMs: 3000 };
const COMMITMENT = '0123456789abcdef'.repeat(2);

let chain: DemoChain | null = null;
beforeAll(() => loadSdkForTests());
afterEach(() => chain?.stop());

describe('Reflex round', () => {
  it('scores reactions with penalties and sends one transaction per valid tap', { timeout: 30_000 }, async () => {
    chain = new DemoChain(FAST);
    const c = chain;
    c.start();
    const wallet = new SessionWallet(generatePrivateKeyHex());
    for (let i = 0; i < LANE_COUNT; i++) c.fund(wallet.address, 110_000_000n);
    while (c.included < LANE_COUNT) await sleep(10);
    const lanes = new LanePool(await c.getUtxos(wallet.address), CHAIN_DEPTH);
    const fee = wallet.pullFee(100);
    const round = new ReflexRound(c, wallet, lanes, fee, () => 0.5, TIMING);
    // Try 3: tap too early. Try 5: never tap. All others: tap 120 ms after the signal.
    let lastPhase = '';
    const off = round.subscribe(() => {
      const n = round.tries.length + 1;
      if (round.phase === 'waiting' && lastPhase !== 'waiting' && n === 3) setTimeout(() => round.input(), 2);
      if (round.phase === 'go' && n !== 5) setTimeout(() => round.input(), 120);
      lastPhase = round.phase;
    });
    const result = await round.done;
    off();
    expect(result.tries).toHaveLength(REFLEX_TRIES);
    expect(result.falseStarts).toBe(1);
    expect(result.missed).toBe(1);
    expect(result.tries[2]!.falseStart).toBe(true);
    expect(result.tries[4]!.missed).toBe(true);
    expect(result.transactions).toBe(REFLEX_TRIES - 2);
    expect(result.inBlock).toBe(REFLEX_TRIES - 2);
    expect(result.feesSompi).toBe(BigInt(REFLEX_TRIES - 2) * fee);
    for (const t of result.tries.filter((x) => x.reactionMs !== null)) {
      expect(t.reactionMs).toBeGreaterThanOrEqual(REFLEX_MIN_MS);
      expect(t.reactionMs).toBeLessThan(400);
      expect(t.blockMs).not.toBeNull();
      expect(t.payload).toBe(reflexPayload(t.reactionMs ?? 0));
    }
    // Two penalties pull the average up
    expect(result.avgMs).toBeGreaterThanOrEqual(Math.round((2 * REFLEX_PENALTY_MS) / REFLEX_TRIES));
  });

  it('averages with penalties and carries the reaction in the payload', () => {
    const t = (reactionMs: number | null) => ({ n: 1, reactionMs, falseStart: reactionMs === null, missed: false, blocksDuring: 0, signalAt: null, tapAt: null, txId: null, sentAt: null, blockMs: null, blockDaa: null, error: null });
    expect(reflexScore([t(200), t(300), t(null)])).toEqual({ avgMs: 500, bestMs: 200 });
    expect(reflexPayload(243)).toBe('kasgames:rx:243');
    expect(reflexPayload(1500)).toBe('kasgames:rx:999');
    expect(reflexPayload(7)).toBe('kasgames:rx:007');
  });

  it('puts the round commitment after the tag in a ranked round (ADR 0007)', { timeout: 10_000 }, async () => {
    const chain = { on: () => () => undefined, submit: async () => 'x' } as unknown as ConstructorParameters<typeof ReflexRound>[0];
    const tip = { txId: 'a'.repeat(64), index: 0, amount: 110_000_000n, blockDaaScore: 1n };
    const payloads: string[] = [];
    const wallet = {
      buildPull: (from: typeof tip, fee: bigint, payload?: string) => {
        payloads.push(payload ?? '');
        return { tx: { id: 'b'.repeat(64) }, next: { ...from, amount: from.amount - fee } };
      },
    } as unknown as ConstructorParameters<typeof ReflexRound>[1];
    const round = new ReflexRound(chain, wallet, new LanePool([tip], CHAIN_DEPTH), 1n, () => 0, { delayMs: [10, 10], maxWaitMs: 500, pauseMs: 2000, skipAfterMs: 200, settleMs: 100 }, COMMITMENT);
    while (round.phase !== 'go') await sleep(5);
    round.input(round.signalAt + 243);
    expect(payloads).toEqual([`kasgames:rx:243:${COMMITMENT}`]);
    expect(round.tries[0]).toMatchObject({ reactionMs: 243, txId: 'b'.repeat(64), payload: `kasgames:rx:243:${COMMITMENT}` });
    round.abort();
  });

  it('counts a tap faster than 100 ms as a guess and sends nothing', { timeout: 10_000 }, async () => {
    const chain = { on: () => () => undefined, submit: async () => 'x' } as unknown as ConstructorParameters<typeof ReflexRound>[0];
    let built = 0;
    const wallet = { buildPull: () => { built++; throw new Error('not expected'); } };
    const round = new ReflexRound(chain, wallet, new LanePool([], CHAIN_DEPTH), 1n, () => 0, { delayMs: [10, 10], maxWaitMs: 500, pauseMs: 2000, skipAfterMs: 200, settleMs: 100 });
    while (round.phase !== 'go') await sleep(5);
    round.input(round.signalAt + REFLEX_MIN_MS - 1);
    expect(round.tries[0]).toMatchObject({ falseStart: true, reactionMs: null, txId: null });
    expect(built).toBe(0);
    round.abort();
  });

  it("keeps a try's result up and lets a tap go on, but not right away", { timeout: 10_000 }, async () => {
    const chain = { on: () => () => undefined, submit: async () => 'x' } as unknown as ConstructorParameters<typeof ReflexRound>[0];
    const lanes = new LanePool([], CHAIN_DEPTH);
    const wallet = { buildPull: () => { throw new Error('no lanes in this test'); } };
    const round = new ReflexRound(chain, wallet, lanes, 1n, () => 0, { delayMs: [10, 10], maxWaitMs: 500, pauseMs: 2000, skipAfterMs: 200, settleMs: 100 });
    while (round.phase !== 'go') await sleep(5);
    round.input();
    expect(round.phase).toBe('shown');
    round.input(); // a double tap right away does nothing
    expect(round.phase).toBe('shown');
    await sleep(250);
    round.input(); // now it goes on
    expect(round.phase).toBe('waiting');
    expect(round.tries).toHaveLength(1);
    round.abort();
  });
});
