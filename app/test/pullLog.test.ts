import { describe, expect, it } from 'vitest';
import { buildPullLog, pullLogCsv, reflexLogCsv } from '../src/game/pullLog';
import type { ReflexTry } from '../src/game/reflexRound';
import type { PullRecord } from '../src/game/sprintRound';
import { roundWindow } from '../src/game/scoring';

const w = roundWindow(1000n);
const id = (n: number) => n.toString(16).padStart(64, '0');

function pull(n: number, sentAt: number, extra: Partial<PullRecord> = {}): PullRecord {
  return { txId: id(n), lane: n % 9, sentAt, submittedAt: sentAt + 5, ...extra };
}

describe('Pull log', () => {
  const pulls: PullRecord[] = [
    pull(1, 5_000, { blockDaa: 1001n, confirmedAt: 5_420, blockHash: 'h1' }),
    pull(2, 5_100, { blockDaa: 1001n, confirmedAt: 5_900, blockHash: 'h1' }),
    pull(3, 5_200, { blockDaa: 1305n, confirmedAt: 6_300, blockHash: 'h2' }),
    pull(4, 5_300, { blockDaa: 1400n, confirmedAt: 9_000, blockHash: 'h3' }),
    pull(5, 5_400, { error: 'feerate too low, "x"' }),
    pull(6, 6_400),
  ];
  const log = buildPullLog({ pulls, presses: 9, startedAt: 4_000, window: w });

  it('assigns status, time and block time to every pull', () => {
    expect(log.entries.map((x) => x.status)).toEqual(['counted', 'counted', 'grace', 'late', 'failed', 'unconfirmed']);
    expect(log.entries[0]).toMatchObject({ n: 1, sentMs: 1_000, blockMs: 420, blockDaa: 1001n, blockHash: 'h1' });
    expect(log.entries[5]).toMatchObject({ blockMs: null, blockDaa: null, blockHash: null });
  });

  it('summarises inputs, transactions, blocks and pace', () => {
    expect(log).toMatchObject({ presses: 9, accepted: 5, inBlock: 4, failed: 1, blocks: 3, fastestMs: 420 });
    expect(log.medianMs).toBe(1_100);
    // Four accepted pulls fall in the first window; the rejected pull does not count.
    expect(log.peakPerSecond).toBe(4);
  });

  it('counts acceptances and block sightings once per ID and lists an attempt without an answer separately', () => {
    const retried = buildPullLog({
      pulls: [
        pull(1, 100, { submittedAt: undefined, error: 'timed out' }),
        pull(1, 200),
        pull(1, 400, { submittedAt: undefined, confirmedAt: 550, blockDaa: 1002n, blockHash: 'h1', error: 'timed out' }),
        pull(2, 600, { submittedAt: undefined }),
        pull(3, 700),
      ],
      presses: 5,
      startedAt: 0,
      window: w,
    });
    expect(retried.entries).toHaveLength(5);
    expect(retried.transactions.map(({ n, submitted, status }) => ({ n, submitted, status }))).toEqual([
      { n: 3, submitted: true, status: 'counted' },
      { n: 4, submitted: false, status: 'unconfirmed' },
      { n: 5, submitted: true, status: 'unconfirmed' },
    ]);
    expect(retried).toMatchObject({ accepted: 2, inBlock: 1, failed: 0, fastestMs: 150, peakPerSecond: 2 });
  });

  it('gives no block count when a block\'s hash is missing', () => {
    const noHash = buildPullLog({ pulls: [pull(1, 0, { blockDaa: 1001n, confirmedAt: 300 })], presses: 1, startedAt: null, window: w });
    expect(noHash.blocks).toBeNull();
    expect(noHash.entries[0]!.sentMs).toBe(0);
  });

  it('writes an English CSV with commas and escapes error texts (ADR 0022)', () => {
    const lines = pullLogCsv(log).trimEnd().split('\r\n');
    expect(lines).toHaveLength(7);
    expect(lines[0]).toBe('no,sent_s,lane,transaction,status,block_daa,block_hash,block_time_ms,error,points');
    expect(lines[1]).toBe(`1,1.000,2,${id(1)},in a block,1001,h1,420,,`);
    expect(lines[5]).toBe(`5,1.400,6,${id(5)},rejected,,,,"feerate too low, ""x""",`);
  });

  it('writes the tries of a Reflex round as CSV with reaction and payload (ADR 0041)', () => {
    const base: ReflexTry = { n: 1, reactionMs: null, falseStart: false, missed: false, blocksDuring: 0, signalAt: null, tapAt: null, txId: null, sentAt: null, blockMs: null, blockDaa: null, error: null };
    const tries: ReflexTry[] = [
      { ...base, n: 1, reactionMs: 243, blocksDuring: 2, txId: id(1), sentAt: 1, blockMs: 612.4, blockDaa: 1001n, blockHash: 'h1', payload: 'kasgames:rx:243:abc' },
      { ...base, n: 2, falseStart: true },
      { ...base, n: 3, missed: true },
      { ...base, n: 4, reactionMs: 300, blocksDuring: 3, txId: id(4), sentAt: 2, payload: 'kasgames:rx:300', error: 'feerate too low, "x"' },
      { ...base, n: 5, reactionMs: 280, blocksDuring: 3, txId: id(5), sentAt: 3, payload: 'kasgames:rx:280' },
    ];
    const lines = reflexLogCsv(tries).trimEnd().split('\r\n');
    expect(lines).toHaveLength(6);
    expect(lines[0]).toBe('try,reaction_ms,result,blocks_meanwhile,transaction,status,block_daa,block_hash,block_time_ms,payload,error');
    expect(lines[1]).toBe(`1,243,valid,2,${id(1)},in a block,1001,h1,612,kasgames:rx:243:abc,`);
    expect(lines[2]).toBe('2,,too early,,,,,,,,');
    expect(lines[3]).toBe('3,,missed,,,,,,,,');
    expect(lines[4]).toBe(`4,300,valid,3,${id(4)},rejected,,,,kasgames:rx:300,"feerate too low, ""x"""`);
    expect(lines[5]).toBe(`5,280,valid,3,${id(5)},not seen in a block,,,,kasgames:rx:280,`);
  });
});
