// Scoring per ADR 0012: every confirmed pull counts whose block has a DAA score in
// [start, start + 300 + 20). At most 300 pulls per player and round.
import { GRACE_DAA, MAX_PULLS_PER_ROUND, ROUND_DAA } from '../config';
import { percentile } from '../lib/format';

export interface PullTrace {
  /** performance.now() when built and submitted */
  sentAt: number;
  /** The node accepted the transaction (submitTransaction without an error). */
  submittedAt?: number;
  /** Confirmed: block notification with this transaction ID */
  confirmedAt?: number;
  /** DAA score of the block the pull is in */
  blockDaa?: bigint;
  /** Hash of that block, if known (missing for confirmation via utxos-changed) */
  blockHash?: string;
  error?: string;
}

/** What became of a pull, for the pull log. */
export type PullStatus = 'counted' | 'grace' | 'late' | 'unconfirmed' | 'failed';

export interface RoundWindow {
  start: bigint;
  /** End of the round: after this the client sends no more pulls. */
  end: bigint;
  /** End of the grace period: confirmed pulls still count up to here. */
  graceEnd: bigint;
}

export function roundWindow(start: bigint): RoundWindow {
  return { start, end: start + ROUND_DAA, graceEnd: start + ROUND_DAA + GRACE_DAA };
}

export function isCountable(blockDaa: bigint, w: RoundWindow): boolean {
  return blockDaa >= w.start && blockDaa < w.graceEnd;
}

export interface RoundScore {
  /** Scored pulls (at most 300) */
  counted: number;
  /** Confirmed in the window including the grace period, before the cap */
  inWindow: number;
  /** Of these, confirmed only during the grace period */
  inGrace: number;
  /** Confirmed, but in a block before the start or after the grace period */
  outsideWindow: number;
  /** Sent, but never seen in a block */
  unconfirmed: number;
  /** Rejected on submission */
  failed: number;
  sent: number;
  /** Block time: sent → confirmed, in ms */
  blockTimeP50: number | null;
  blockTimeP95: number | null;
}

export function pullStatus(p: PullTrace, w: RoundWindow): PullStatus {
  if (p.error) return 'failed';
  if (p.blockDaa === undefined || p.confirmedAt === undefined) return 'unconfirmed';
  if (!isCountable(p.blockDaa, w)) return 'late';
  return p.blockDaa >= w.end ? 'grace' : 'counted';
}

export function scoreRound(pulls: Iterable<PullTrace>, w: RoundWindow): RoundScore {
  let inWindow = 0;
  let inGrace = 0;
  let outsideWindow = 0;
  let unconfirmed = 0;
  let failed = 0;
  let sent = 0;
  const blockTimes: number[] = [];
  for (const p of pulls) {
    sent++;
    if (p.error) {
      failed++;
      continue;
    }
    if (p.blockDaa === undefined || p.confirmedAt === undefined) {
      unconfirmed++;
      continue;
    }
    blockTimes.push(p.confirmedAt - p.sentAt);
    if (isCountable(p.blockDaa, w)) {
      inWindow++;
      if (p.blockDaa >= w.end) inGrace++;
    } else {
      outsideWindow++;
    }
  }
  return {
    counted: Math.min(MAX_PULLS_PER_ROUND, inWindow),
    inWindow,
    inGrace,
    outsideWindow,
    unconfirmed,
    failed,
    sent,
    blockTimeP50: percentile(blockTimes, 50),
    blockTimeP95: percentile(blockTimes, 95),
  };
}

/** Interim state during the round: confirmed pulls in the window, capped. */
export function liveCount(pulls: Iterable<PullTrace>, w: RoundWindow): number {
  let n = 0;
  for (const p of pulls) if (p.blockDaa !== undefined && !p.error && isCountable(p.blockDaa, w)) n++;
  return Math.min(MAX_PULLS_PER_ROUND, n);
}

/** Progress of the round (0 to 1) by DAA score. */
export function roundProgress(daa: bigint, w: RoundWindow): number {
  if (daa <= w.start) return 0;
  if (daa >= w.end) return 1;
  return Number(daa - w.start) / Number(w.end - w.start);
}

/**
 * Rope (glossary): the lead relative to both sides' pulls, mapped to -1 … 1.
 * Positive means the rope moves towards one's own side. It only reaches the line at three times as many
 * pulls as the other side, so it keeps moving for the whole round. `minScale` keeps the start calm.
 */
export function ropeTarget(mine: number, theirs: number, minScale = 20): number {
  const d = (mine - theirs) / Math.max(minScale, (mine + theirs) / 2);
  return Math.max(-1, Math.min(1, d));
}
