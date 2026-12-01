// Pull log (glossary): all pulls of a round with transaction, block and status.
// Shows after the round that every press of "Pull" was its own transaction, verifiable in the explorer.
import { percentile } from '../lib/format';
import { pullStatus, type PullStatus } from './scoring';
import type { ReflexTry } from './reflexRound';
import type { SprintResult } from './sprintRound';

export interface PullLogEntry {
  /** running number in sending order, from 1 */
  n: number;
  txId: string;
  lane: number;
  /** sent, ms since the start of the round */
  sentMs: number;
  /** Block time: sent → in a block, ms */
  blockMs: number | null;
  blockDaa: bigint | null;
  blockHash: string | null;
  /** Acceptance by a node or a block observed. */
  submitted: boolean;
  status: PullStatus;
  error: string | null;
  /** Shooting Gallery: the shot's points (count only in a block), otherwise null */
  points: number | null;
}

export interface PullLog {
  /** How often "Pull" was pressed during the round */
  presses: number;
  /** All send attempts, for the CSV export. */
  entries: PullLogEntry[];
  /** Every transaction ID exactly once, in sending order. */
  transactions: PullLogEntry[];
  /** accepted by the node, i.e. transactions on the network */
  accepted: number;
  /** seen in a block, including outside the round */
  inBlock: number;
  failed: number;
  /** distinct blocks with own pulls; null if a block's hash is missing */
  blocks: number | null;
  fastestMs: number | null;
  medianMs: number | null;
  p95Ms: number | null;
  /** Most accepted transactions whose send times fell within the same second. */
  peakPerSecond: number;
}

export const PULL_STATUS_LABEL: Record<PullStatus, string> = {
  counted: 'in a block',
  grace: 'in the grace period',
  late: 'in a block too late',
  unconfirmed: 'not seen in a block',
  failed: 'submission error',
};

type LogSource = Pick<SprintResult, 'pulls' | 'presses' | 'startedAt' | 'window'>;

export function buildPullLog(r: LogSource): PullLog {
  const t0 = r.startedAt ?? r.pulls[0]?.sentAt ?? 0;
  const entries: PullLogEntry[] = r.pulls.map((p, i) => {
    const blockMs = p.confirmedAt !== undefined && p.blockDaa !== undefined ? Math.max(0, p.confirmedAt - p.sentAt) : null;
    const observedInBlock = blockMs !== null;
    return {
      n: i + 1,
      txId: p.txId,
      lane: p.lane,
      sentMs: Math.max(0, p.sentAt - t0),
      blockMs,
      blockDaa: p.blockDaa ?? null,
      blockHash: p.blockHash ?? null,
      submitted: observedInBlock || (p.submittedAt !== undefined && !p.error),
      status: pullStatus(observedInBlock && p.error ? { ...p, error: undefined } : p, r.window),
      error: p.error ?? null,
      points: p.shot ? p.shot.points : null,
    };
  });
  const byId = new Map<string, PullLogEntry>();
  const evidence = (entry: PullLogEntry) => entry.blockMs !== null ? 3 : entry.submitted ? 2 : entry.status === 'failed' ? 0 : 1;
  for (const entry of entries) {
    const earlier = byId.get(entry.txId);
    if (!earlier || evidence(entry) >= evidence(earlier)) byId.set(entry.txId, entry);
  }
  const transactions = [...byId.values()].sort((a, b) => a.n - b.n);
  const accepted = transactions.filter((x) => x.submitted);
  const confirmed = accepted.filter((x) => x.blockMs !== null);
  const blockTimes = confirmed.map((x) => x.blockMs as number);
  const hashes = new Set(confirmed.map((x) => x.blockHash));
  const failed = transactions.filter((x) => x.status === 'failed').length;
  return {
    presses: Math.max(r.presses, entries.length),
    entries,
    transactions,
    accepted: accepted.length,
    inBlock: confirmed.length,
    failed,
    blocks: hashes.has(null) ? null : hashes.size,
    fastestMs: blockTimes.length ? Math.min(...blockTimes) : null,
    medianMs: percentile(blockTimes, 50),
    p95Ms: percentile(blockTimes, 95),
    peakPerSecond: peakPerSecond(accepted.map((x) => x.sentMs)),
  };
}

/** Largest number of points in time within a window of one second. Expects ascending values. */
function peakPerSecond(times: number[]): number {
  let best = 0;
  let lo = 0;
  for (let hi = 0; hi < times.length; hi++) {
    while ((times[hi] as number) - (times[lo] as number) >= 1000) lo++;
    best = Math.max(best, hi - lo + 1);
  }
  return best;
}

function csvField(value: string): string {
  return /[,"\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/** Status of a Reflex tap's transaction, worded like the pull log */
function reflexTxStatus(t: ReflexTry): string {
  if (t.error) return t.txId ? 'rejected' : 'not sent';
  if (!t.txId) return '';
  return t.blockMs === null ? PULL_STATUS_LABEL.unconfirmed : PULL_STATUS_LABEL.counted;
}

/** A Reflex round's tries as CSV, in the format of the pull log (ADR 0018, 0041). */
export function reflexLogCsv(tries: readonly ReflexTry[]): string {
  const head = ['try', 'reaction_ms', 'result', 'blocks_meanwhile', 'transaction', 'status', 'block_daa', 'block_hash', 'block_time_ms', 'payload', 'error'];
  const rows = tries.map((t) =>
    [
      String(t.n),
      t.reactionMs === null ? '' : String(t.reactionMs),
      t.falseStart ? 'too early' : t.missed ? 'missed' : 'valid',
      t.reactionMs === null ? '' : String(t.blocksDuring),
      t.txId ?? '',
      reflexTxStatus(t),
      t.blockDaa?.toString() ?? '',
      t.blockHash ?? '',
      t.blockMs === null ? '' : String(Math.round(t.blockMs)),
      t.payload ?? '',
      t.error ?? '',
    ]
      .map(csvField)
      .join(','),
  );
  return `${[head.join(','), ...rows].join('\r\n')}\r\n`;
}

/** Pull log as CSV (comma as separator, dot as decimal point, English columns, ADR 0022), e.g. for a spreadsheet. */
export function pullLogCsv(log: PullLog): string {
  const head = ['no', 'sent_s', 'lane', 'transaction', 'status', 'block_daa', 'block_hash', 'block_time_ms', 'error', 'points'];
  const rows = log.entries.map((x) =>
    [
      String(x.n),
      (x.sentMs / 1000).toFixed(3),
      String(x.lane + 1),
      x.txId,
      x.status === 'failed' ? 'rejected' : PULL_STATUS_LABEL[x.status],
      x.blockDaa?.toString() ?? '',
      x.blockHash ?? '',
      x.blockMs === null ? '' : String(Math.round(x.blockMs)),
      x.error ?? '',
      x.points === null ? '' : String(x.points),
    ]
      .map(csvField)
      .join(','),
  );
  return `${[head.join(','), ...rows].join('\r\n')}\r\n`;
}
