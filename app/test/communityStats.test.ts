import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { newRoundRanking, reportMainnetRound, reportReflexRound } from '../src/game/communityStats';
import type { LastResult } from '../src/game/game';
import type { ReflexTry } from '../src/game/reflexRound';
import { roundWindow, scoreRound } from '../src/game/scoring';
import { stubLocalStorage } from './memoryStorage';

vi.mock('../src/config', async (original) => ({ ...await original<typeof import('../src/config')>(), IS_MAINNET: true }));
vi.mock('../src/kaspa/sdk', () => ({
  kaspa: { sha256FromBinary: (hex: string) => createHash('sha256').update(Buffer.from(hex, 'hex')).digest('hex') },
}));

function result(start: bigint): LastResult {
  const window = roundWindow(start);
  const pulls = [{ txId: start.toString(16).padStart(64, '0'), lane: 0, sentAt: 0, submittedAt: 1, confirmedAt: 100, blockDaa: start + 1n }];
  return {
    window, pulls, score: scoreRound(pulls, window), mode: 'sprint', playerName: 'Player',
    isNewBest: true, previousBest: { own: false, pulls: 150 }, interrupted: false, feesSompi: 1n, presses: 1, startedAt: 0,
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Mainnet round reporting', () => {
  it('prepares an immediate rank lookup and submits a new round while an older round is waiting for receipts', async () => {
    vi.useFakeTimers();
    stubLocalStorage();
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(Response.json({ complete: false }, { status: 202 }))
      .mockImplementation(async () => Response.json({ complete: true }));
    vi.stubGlobal('fetch', fetch);
    const address = 'kaspa:example-session-wallet';
    const ranking = newRoundRanking('sprint', 'Player');
    const currentRank = reportMainnetRound(result(1000n), address, ranking);
    const sessionHash = createHash('sha256').update(`kasgames:session:${address}`).digest('hex');
    expect(currentRank).toEqual({
      mode: 'tug', name: 'Player', score: 1, sessionHash,
      roundId: createHash('sha256').update(`${sessionHash}:${ranking.commitment}:tug`).digest('hex'),
    });
    await vi.advanceTimersByTimeAsync(1);
    reportMainnetRound(result(2000n), address, newRoundRanking('sprint', 'Player'));
    await vi.advanceTimersByTimeAsync(1);
    expect(fetch.mock.calls.map(([, request]) => JSON.parse(String(request?.body)).startDaa)).toEqual(['1000', '2000']);
    await vi.advanceTimersByTimeAsync(3000);
    expect(fetch.mock.calls.map(([, request]) => JSON.parse(String(request?.body)).startDaa)).toEqual(['1000', '2000', '1000']);
  });

  it('reports Block Hunt rounds with their points and the counted shots', async () => {
    vi.useFakeTimers();
    stubLocalStorage();
    const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async () => Response.json({ complete: true }));
    vi.stubGlobal('fetch', fetch);
    const base = result(3000n);
    const hunt: LastResult = {
      ...base,
      mode: 'blockhunt',
      hunt: { rank: 1, isNewBest: true, previousBest: null, top: [], entry: null, score: { points: 14, hits: 3, golden: 1, own: 1, shots: 1, counted: 1, failed: 0, accuracy: 1, blockTimeP50: 100 } },
    };
    const address = 'kaspa:example-session-wallet';
    const ranking = newRoundRanking('blockhunt', 'Hunter');
    const material = JSON.stringify(['KasGames leaderboard v1', 'blockhunt', 'Hunter', ranking.nonce]);
    expect(ranking.commitment).toBe(createHash('sha256').update(material).digest('hex').slice(0, 32));
    const rank = reportMainnetRound(hunt, address, ranking);
    expect(rank).toMatchObject({ mode: 'blockhunt', name: 'Hunter', score: 14 });
    await vi.advanceTimersByTimeAsync(1);
    const body = JSON.parse(String(fetch.mock.calls[0]?.[1]?.body));
    expect(body).toMatchObject({ mode: 'blockhunt', startDaa: '3000', ranking: { name: 'Hunter', nonce: ranking.nonce, counted: [0] } });
  });

  it('uses the same ten-try average as the verified Reflex leaderboard', async () => {
    vi.useFakeTimers();
    stubLocalStorage();
    const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async () => Response.json({ complete: true }));
    vi.stubGlobal('fetch', fetch);
    const tap: ReflexTry = {
      n: 1, reactionMs: 200, falseStart: false, missed: false, blocksDuring: 2, signalAt: 0, tapAt: 200,
      txId: 'aa'.repeat(32), sentAt: 201, blockMs: 500, blockDaa: 1020n, error: null,
    };
    const outcome = {
      tries: [tap, { ...tap, n: 2, txId: 'bb'.repeat(32), reactionMs: 300, error: 'Submission failed' }],
      avgMs: 250, bestMs: 200, falseStarts: 0, missed: 0, transactions: 1, inBlock: 1, medianBlockMs: 500, feesSompi: 1n,
    };
    expect(reportReflexRound(outcome, 1000n, 'kaspa:example-session-wallet', newRoundRanking('reflex', 'Player')))
      .toMatchObject({ mode: 'reflex', score: 920 });
    await vi.advanceTimersByTimeAsync(1);
    expect(JSON.parse(String(fetch.mock.calls[0]?.[1]?.body))).toMatchObject({
      mode: 'reflex', transactions: [{ id: tap.txId, blockMs: 500 }], ranking: { counted: [0] },
    });
  });
});
