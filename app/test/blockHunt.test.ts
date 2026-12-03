// Block Hunt (ADR 0042): targets from block hashes, hits, scoring, payload, and a whole round against the simulated chain.
import 'fake-indexeddb/auto';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { FEE_REFERENCE_PAYLOAD, blockHuntPayload } from '../src/config';
import { DemoChain } from '../src/dev/demoChain';
import { HUNT_POINTS, HUNT_W, HuntField, holdsOwnHit, huntShot, isGolden, scoreBlockHunt, targetFromBlock, targetPos } from '../src/game/blockHunt';
import { Game } from '../src/game/game';
import { BLOCKHUNT_BOARD, loadBoard } from '../src/game/localBoard';
import { buildPullLog, pullLogCsv } from '../src/game/pullLog';
import { roundWindow } from '../src/game/scoring';
import type { PullRecord } from '../src/game/sprintRound';
import { sleep } from '../src/lib/format';
import { resultView } from '../src/ui/views';
import { SessionWallet, generatePrivateKeyHex } from '../src/wallet/sessionWallet';
import { stubLocalStorage } from './memoryStorage';
import { loadSdkForTests } from './sdk';

vi.mock('../src/lib/tabLock', () => ({ acquireTabLock: async () => true }));

const HASH = 'a3f9c2017b5e44d19c0e2f6a8b7d3e1f00112233445566778899aabbccddeeff';
const GOLDEN = '00c4' + HASH.slice(4);

async function until(cond: () => boolean, timeoutMs: number, what: string): Promise<void> {
  const end = performance.now() + timeoutMs;
  while (!cond()) {
    if (performance.now() > end) throw new Error(`Timed out: ${what}`);
    await sleep(10);
  }
}

let chain: DemoChain | null = null;
beforeAll(() => loadSdkForTests());
afterEach(() => {
  chain?.stop();
  vi.unstubAllGlobals();
});

describe('Block Hunt', () => {
  it('names the block in a payload no longer than the one the fee is calculated for', () => {
    expect(blockHuntPayload(HASH)).toBe('kasgames:bh:a3f9');
    expect(blockHuntPayload('A3F9' + HASH.slice(4))).toBe('kasgames:bh:a3f9');
    expect(blockHuntPayload(null)).toBe('kasgames:bh:miss');
    // a hit on a block that carries one of your own hits
    expect(blockHuntPayload(HASH, true)).toBe('kasgames:bo:a3f9');
    expect(blockHuntPayload(null, true)).toBe('kasgames:bh:miss');
    expect(blockHuntPayload('zz')).toBe('kasgames:bh:miss');
    expect(blockHuntPayload(HASH).length).toBeLessThanOrEqual(FEE_REFERENCE_PAYLOAD.length);
    expect(blockHuntPayload(null).length).toBeLessThanOrEqual(FEE_REFERENCE_PAYLOAD.length);
  });

  it('flies the same block the same way for everyone, golden before own', () => {
    const a = targetFromBlock(1, HASH, 10, false);
    const b = targetFromBlock(7, HASH, 10, false);
    expect({ ...a, id: 0 }).toEqual({ ...b, id: 0 });
    expect(a.kind).toBe('block');
    expect(targetFromBlock(1, HASH, 10, true).kind).toBe('own');
    expect(isGolden(GOLDEN)).toBe(true);
    expect(isGolden(HASH)).toBe(false);
    expect(targetFromBlock(1, GOLDEN, 10, true).kind).toBe('golden');
    // enters on the right, leaves on the left, gone before and after
    expect(targetPos(a, 9.9)).toBeNull();
    expect(targetPos(a, 10)!.x).toBeGreaterThan(HUNT_W);
    expect(targetPos(a, 10 + a.duration * 0.999)!.x).toBeLessThan(0);
    expect(targetPos(a, 10 + a.duration + 0.1)).toBeNull();
  });

  it('hits a target once where it is and lets it go after it flew off', () => {
    const field = new HuntField();
    const t = field.add(HASH, 0, false);
    const at = t.duration / 2;
    const p = targetPos(t, at)!;
    expect(field.hitTest(p.x + 3, p.y - 3, at)).toBe(t);
    expect(field.hitTest(p.x + t.size, p.y, at)).toBeNull();
    t.hitAt = at;
    expect(field.hitTest(p.x, p.y, at)).toBeNull();
    const shot = huntShot(t, p.x, p.y, at);
    expect(shot.points).toBe(HUNT_POINTS.block);
    expect(shot.hunt).toEqual({ hash: HASH, kind: 'block' });
    expect(huntShot(null, 1, 1, at)).toMatchObject({ points: 0, huntMiss: true });
    field.prune(at + 2);
    expect(field.targets).toHaveLength(0);
  });

  it("makes a block an own target only when it carries one of the player's hits", () => {
    const rec = (id: string, shot: ReturnType<typeof huntShot>): PullRecord => ({ txId: id, lane: 0, sentAt: 0, shot });
    const pulls = [rec('hit', huntShot(targetFromBlock(1, HASH, 0, false), 1, 1, 0)), rec('miss', huntShot(null, 1, 1, 0))];
    expect(holdsOwnHit(['other', 'hit'], pulls)).toBe(true);
    expect(holdsOwnHit(['other', 'miss'], pulls)).toBe(false);
    expect(holdsOwnHit([], pulls)).toBe(false);
  });

  it('counts only shots that are in a block within the round', () => {
    const w = roundWindow(1000n);
    const shot = (kind: 'block' | 'own' | 'golden') => huntShot(targetFromBlock(1, kind === 'golden' ? GOLDEN : HASH, 0, kind === 'own'), 0, 0, 0);
    const rec = (n: number, s: ReturnType<typeof shot> | ReturnType<typeof huntShot>, blockDaa?: bigint, error?: string): PullRecord => ({
      txId: String(n).padStart(64, '0'),
      lane: 0,
      sentAt: 0,
      submittedAt: 1,
      ...(blockDaa !== undefined ? { blockDaa, confirmedAt: 800 } : {}),
      ...(error ? { error } : {}),
      shot: s,
    });
    const score = scoreBlockHunt(
      [
        rec(1, shot('block'), 1010n),
        rec(2, shot('own'), 1020n),
        rec(3, shot('golden'), 1030n),
        rec(4, huntShot(null, 0, 0, 0), 1040n),
        rec(5, shot('golden'), w.graceEnd + 5n),
        rec(6, shot('block'), undefined, 'rejected'),
        rec(7, shot('block')),
      ],
      w,
    );
    expect(score.points).toBe(HUNT_POINTS.block + HUNT_POINTS.own + HUNT_POINTS.golden);
    expect(score).toMatchObject({ hits: 3, golden: 1, own: 1, shots: 7, counted: 4, failed: 1 });
  });

  it('plays a whole round against the simulated chain and keeps the score in this browser', { timeout: 30_000 }, async () => {
    stubLocalStorage();
    chain = new DemoChain({ bps: 200, submitMs: [1, 3], propagationMs: [0, 5] });
    const c = chain;
    c.start();
    const network = 'blockhunt-round';
    const game = new Game({ chain: c, storageNetwork: network, fund: (address, sompi) => c.fund(address, sompi) });
    await game.boot();
    game.goToReturnAddress();
    await game.confirmReturnAddress(new SessionWallet(generatePrivateKeyHex()).address, 'Hunter');
    game.demoDeposit();
    await until(() => game.view.kind === 'ready', 8000, 'game funded');

    const done = game.startRound('blockhunt');
    await until(() => game.round?.phase === 'running', 8000, 'round running');
    const round = game.round!;
    // Three hits of each kind's worth and two misses, spread a little
    const shots = [huntShot(targetFromBlock(1, HASH, 0, false), 1, 1, 0), huntShot(targetFromBlock(2, HASH, 0, true), 1, 1, 0), huntShot(targetFromBlock(3, GOLDEN, 0, false), 1, 1, 0), huntShot(null, 1, 1, 0), huntShot(null, 1, 1, 0)];
    for (const s of shots) {
      round.input(s);
      await sleep(120);
    }
    await done;
    const r = game.lastResult!;
    expect(r.mode).toBe('blockhunt');
    expect(r.hunt!.score.points).toBe(HUNT_POINTS.block + HUNT_POINTS.own + HUNT_POINTS.golden);
    expect(r.hunt!.score).toMatchObject({ hits: 3, golden: 1, own: 1, counted: 5 });
    expect(r.blocksSeen).toBeGreaterThan(50);
    expect(r.hunt!.isNewBest).toBe(true);
    expect(loadBoard(BLOCKHUNT_BOARD, network)[0]).toMatchObject({ name: 'Hunter', points: 14, hits: 3, golden: 1 });
    const html = resultView(game);
    expect(html).toContain('Block Hunt result');
    expect(html).toContain('Blocks that flew by');
    expect(html).toContain('<dt>Hits / shots</dt><dd>3 / 5</dd>');
    expect(html.match(/data-action="pull-log-csv"/g)).toHaveLength(1);
    expect(html).toMatch(/Download transactions \(CSV\)<\/button>[\s\S]*?<details class="txlist">/);
    const csv = pullLogCsv(buildPullLog(r));
    for (const pull of r.pulls) expect(csv).toContain(pull.txId);
    expect(csv.trimEnd().split('\r\n').slice(1).map((row) => row.split(',').at(-1))).toEqual(['1', '3', '10', '0', '0']);
    expect(html).toContain('<th>Points</th>');
    expect(html).toContain('data-mode="blockhunt"');
  });
});
