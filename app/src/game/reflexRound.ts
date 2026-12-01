// Reflex (ADR 0041): wait for the signal, then tap as fast as you can. Every valid tap is one
// transaction, so each try shows two times side by side: the player's reaction, and how long
// Kaspa needed to put that tap into a block. Ten tries per round.
import { reflexPayload } from '../config';
import type { BlockNotice, Chain } from '../chain/chainWatcher';
import { errorText } from '../lib/format';
import { LaneExhaustedError, type PullBuilder } from '../wallet/sessionWallet';
import type { Lane, LanePool } from './lanes';

export const REFLEX_TRIES = 10;
/** A false start or no tap in time counts this much. */
export const REFLEX_PENALTY_MS = 1000;
/** Faster than this after the signal is a guess, not a reaction: it counts as a false start. */
export const REFLEX_MIN_MS = 100;
/** After the signal; slower counts as missed. Equal to the penalty, so a reaction always fits the payload's three digits. */
export const REFLEX_MAX_WAIT_MS = 1000;
/** Random wait before the signal, so it cannot be timed. */
export const REFLEX_DELAY_MS: readonly [number, number] = [1200, 3500];
/** How long the result of a try stays before the next wait starts; a tap goes on earlier. */
export const REFLEX_PAUSE_MS = 3000;
/** Taps right after a try are ignored, so a double tap does not skip the result. */
export const REFLEX_SKIP_AFTER_MS = 600;
/** After the last try, how long to wait for the last taps to land in a block. */
export const REFLEX_SETTLE_MS = 10_000;

export type ReflexPhase = 'waiting' | 'go' | 'shown' | 'finishing' | 'done';

export interface ReflexTiming {
  delayMs: readonly [number, number];
  maxWaitMs: number;
  pauseMs: number;
  skipAfterMs: number;
  settleMs: number;
}

export const REFLEX_TIMING: ReflexTiming = {
  delayMs: REFLEX_DELAY_MS,
  maxWaitMs: REFLEX_MAX_WAIT_MS,
  pauseMs: REFLEX_PAUSE_MS,
  skipAfterMs: REFLEX_SKIP_AFTER_MS,
  settleMs: REFLEX_SETTLE_MS,
};

export interface ReflexTry {
  n: number;
  /** ms from the signal to the tap; null for a false start or a miss */
  reactionMs: number | null;
  falseStart: boolean;
  missed: boolean;
  /** Blocks the network made between the signal and the tap */
  blocksDuring: number;
  /** performance.now() of this try's signal; null for a false start */
  signalAt: number | null;
  /** performance.now() of the tap; null for a false start or a miss */
  tapAt: number | null;
  txId: string | null;
  sentAt: number | null;
  /** ms from sending to the first block with the transaction */
  blockMs: number | null;
  blockDaa: bigint | null;
  blockHash?: string;
  /** What the transaction carries, e.g. `kasgames:rx:243` plus the round commitment on Mainnet */
  payload?: string;
  error: string | null;
  lane?: Lane;
}

export interface ReflexResult {
  tries: ReflexTry[];
  /** Average over all tries, false starts and misses counted with the penalty */
  avgMs: number;
  bestMs: number | null;
  falseStarts: number;
  missed: number;
  /** Taps the node accepted */
  transactions: number;
  inBlock: number;
  medianBlockMs: number | null;
  feesSompi: bigint;
}

export function reflexScore(tries: readonly ReflexTry[]): { avgMs: number; bestMs: number | null } {
  const times = tries.map((t) => t.reactionMs ?? REFLEX_PENALTY_MS);
  const valid = tries.map((t) => t.reactionMs).filter((ms): ms is number => ms !== null);
  return {
    avgMs: times.length ? Math.round(times.reduce((a, b) => a + b, 0) / times.length) : REFLEX_PENALTY_MS,
    bestMs: valid.length ? Math.min(...valid) : null,
  };
}

export class ReflexRound {
  phase: ReflexPhase = 'waiting';
  readonly tries: ReflexTry[] = [];
  /** performance.now() of the current signal */
  signalAt = 0;
  /** performance.now() when the current try's result appeared */
  shownAt = 0;
  readonly done: Promise<ReflexResult>;
  private resolveDone!: (r: ReflexResult) => void;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private blocksSinceSignal = 0;
  private readonly byTx = new Map<string, ReflexTry>();
  private readonly listeners = new Set<() => void>();
  private readonly offBlock: () => void;

  constructor(
    private readonly chain: Chain,
    private readonly wallet: PullBuilder,
    private readonly lanes: LanePool,
    private readonly fee: bigint,
    private readonly random: () => number = Math.random,
    private readonly timing: ReflexTiming = REFLEX_TIMING,
    /** Ranked Mainnet rounds: the round commitment that follows each tap's payload */
    private readonly commitment?: string,
  ) {
    this.done = new Promise((resolve) => (this.resolveDone = resolve));
    this.offBlock = chain.on('block', (b) => this.onBlock(b));
    this.arm();
  }

  subscribe(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private emit(): void {
    for (const cb of this.listeners) cb();
  }

  private clear(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  /** Wait a random time, then show the signal. */
  private arm(): void {
    this.phase = 'waiting';
    const [lo, hi] = this.timing.delayMs;
    this.timer = setTimeout(() => this.signal(), lo + this.random() * (hi - lo));
    this.emit();
  }

  private signal(): void {
    this.phase = 'go';
    this.signalAt = performance.now();
    this.blocksSinceSignal = 0;
    this.timer = setTimeout(() => this.record({ missed: true }), this.timing.maxWaitMs);
    this.emit();
  }

  /** The player's tap (pointer or Space bar). */
  input(at: number = performance.now()): void {
    if (this.phase === 'waiting') {
      this.clear();
      this.record({ falseStart: true });
    } else if (this.phase === 'go') {
      this.clear();
      const reactionMs = Math.max(0, Math.round(at - this.signalAt));
      if (reactionMs < REFLEX_MIN_MS) this.record({ falseStart: true });
      else if (reactionMs >= REFLEX_PENALTY_MS) this.record({ missed: true });
      else this.record({ reactionMs, tapAt: at });
    } else if (this.phase === 'shown' && at - this.shownAt >= this.timing.skipAfterMs) {
      // Read it, go on
      this.clear();
      this.next();
    }
  }

  private next(): void {
    if (this.tries.length >= REFLEX_TRIES) this.finish();
    else this.arm();
  }

  private record(o: { reactionMs?: number; falseStart?: boolean; missed?: boolean; tapAt?: number }): void {
    const t: ReflexTry = {
      n: this.tries.length + 1,
      reactionMs: o.reactionMs ?? null,
      falseStart: o.falseStart === true,
      missed: o.missed === true,
      blocksDuring: o.reactionMs !== undefined ? this.blocksSinceSignal : 0,
      signalAt: o.falseStart ? null : this.signalAt,
      tapAt: o.tapAt ?? null,
      txId: null,
      sentAt: null,
      blockMs: null,
      blockDaa: null,
      error: null,
    };
    this.tries.push(t);
    if (t.reactionMs !== null) this.send(t);
    this.phase = 'shown';
    this.shownAt = performance.now();
    this.emit();
    this.timer = setTimeout(() => this.next(), this.timing.pauseMs);
  }

  /** One transaction per valid tap, on the next free lane. */
  private send(t: ReflexTry): void {
    const lane = this.lanes.next(this.fee);
    if (!lane) {
      t.error = 'No lane is free right now.';
      return;
    }
    try {
      const tag = reflexPayload(t.reactionMs ?? 0);
      const payload = this.commitment ? `${tag}:${this.commitment}` : tag;
      const built = this.wallet.buildPull(lane.tip, this.fee, payload);
      t.payload = payload;
      t.txId = built.tx.id;
      t.sentAt = performance.now();
      t.lane = lane;
      this.byTx.set(t.txId, t);
      const before = lane.tip;
      lane.tip = built.next;
      lane.inflight++;
      this.chain.submit(built.tx).then(
        () => {
          lane.lastGood = built.next;
        },
        (err: unknown) => {
          t.error = errorText(err);
          lane.inflight = Math.max(0, lane.inflight - 1);
          lane.tip = before;
          this.emit();
          if (this.phase === 'finishing' && this.settled()) this.complete();
        },
      );
    } catch (err) {
      t.error = err instanceof LaneExhaustedError ? 'This lane is empty.' : errorText(err);
    }
  }

  private onBlock(b: BlockNotice): void {
    if (this.phase === 'go') this.blocksSinceSignal++;
    let changed = false;
    for (const id of b.txIds) {
      const t = this.byTx.get(id);
      if (!t || t.blockMs !== null || t.sentAt === null) continue;
      t.blockMs = Math.max(0, Math.round(b.receivedAt - t.sentAt));
      t.blockDaa = b.daaScore;
      if (b.hash) t.blockHash = b.hash;
      if (t.lane) t.lane.inflight = Math.max(0, t.lane.inflight - 1);
      changed = true;
    }
    if (changed) this.emit();
    if (this.phase === 'finishing' && this.settled()) this.complete();
  }

  /** Every sent tap is in a block or failed. */
  private settled(): boolean {
    return this.tries.every((t) => t.txId === null || t.error !== null || t.blockMs !== null);
  }

  private finish(): void {
    this.phase = 'finishing';
    this.emit();
    if (this.settled()) this.complete();
    else this.timer = setTimeout(() => this.complete(), this.timing.settleMs);
  }

  private complete(): void {
    if (this.phase === 'done') return;
    this.clear();
    this.offBlock();
    this.phase = 'done';
    const { avgMs, bestMs } = reflexScore(this.tries);
    const sent = this.tries.filter((t) => t.txId !== null && t.error === null);
    const blockTimes = sent.map((t) => t.blockMs).filter((ms): ms is number => ms !== null).sort((a, b) => a - b);
    this.emit();
    this.resolveDone({
      tries: this.tries,
      avgMs,
      bestMs,
      falseStarts: this.tries.filter((t) => t.falseStart).length,
      missed: this.tries.filter((t) => t.missed).length,
      transactions: sent.length,
      inBlock: blockTimes.length,
      medianBlockMs: blockTimes.length ? blockTimes[Math.floor(blockTimes.length / 2)]! : null,
      feesSompi: BigInt(sent.length) * this.fee,
    });
  }

  /** Leaving the page: stop timers and listeners. */
  abort(): void {
    if (this.phase === 'done') return;
    this.complete();
  }
}
