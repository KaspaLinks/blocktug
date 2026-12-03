// One sprint round: countdown, a round of 300 DAA scores, 20 DAA scores of grace period, then scoring (ADR 0012).
// The clock is the DAA score, not the device's clock.
import { COUNTDOWN_DAA, MAX_PULLS_PER_ROUND, MIN_PULL_INTERVAL_MS, SETTLE_DAA, SPRINT_PULL_PAYLOAD, blockHuntPayload, shotPayload } from '../config';
import type { HuntKind } from './blockHunt';
import { errorText, percentile } from '../lib/format';
import type { BlockNotice, Chain, UtxoNotice } from '../chain/chainWatcher';
import { LaneExhaustedError, type PullBuilder } from '../wallet/sessionWallet';
import { MAX_LANE_FAILURES, type Lane, type LanePool } from './lanes';
import { liveCount, roundProgress, roundWindow, scoreRound, type PullTrace, type RoundScore, type RoundWindow } from './scoring';

export type RoundPhase = 'countdown' | 'running' | 'grace' | 'done';

/** A shot in the Shooting Gallery (ADR 0020). Hit and points are fixed at the click; it counts only once in a block. */
export interface Shot {
  points: number;
  /** Target and ring (0 = centre), null for a miss */
  target: number | null;
  ring: number | null;
  row: number | null;
  /** Point of impact relative to the target centre, for a miss within the field */
  x: number;
  y: number;
  /** Game time at the click, seconds */
  t: number;
  /** Block Hunt (ADR 0042): the block that was hit; a shot with `hunt` or `huntMiss` goes out as `kasgames:bh:…` */
  hunt?: { hash: string; kind: HuntKind };
  huntMiss?: true;
}

export interface PullRecord extends PullTrace {
  txId: string;
  lane: number;
  shot?: Shot;
}

export interface RecentBlock {
  seq: number;
  receivedAt: number;
  /** own pulls in this block */
  mine: number;
}

export interface SprintResult {
  score: RoundScore;
  window: RoundWindow;
  /** The connection or the DAA pace broke off during the round */
  interrupted: boolean;
  feesSompi: bigint;
  /** All pulls of the round in sending order, for the pull log */
  pulls: readonly PullRecord[];
  /** How often the player pressed "Pull" during the round */
  presses: number;
  /** performance.now() at the start of the round, null if the round never ran */
  startedAt: number | null;
  /** Blocks the node reported while the round ran (Block Hunt shows them as targets) */
  blocksSeen?: number;
}

export type InputResult = 'sent' | 'queued' | 'ignored' | 'full';

/** This many inputs may wait when no lane is free right now or the limit of 10/s applies. */
const MAX_QUEUED = 3;
/** No new DAA score for this long → the round counts as interrupted. */
const STALL_MS = 20_000;
const RECENT_BLOCKS = 160;

export class SprintRound {
  phase: RoundPhase = 'countdown';
  readonly window: RoundWindow;
  /** Every attempt, including rejected ones. A new pull from the same output is byte-identical and has the same ID. */
  readonly pulls: PullRecord[] = [];
  /** Last attempt per transaction ID, for confirmation */
  private readonly byTxId = new Map<string, PullRecord>();
  readonly recentBlocks: RecentBlock[] = [];
  /** Block times of the last confirmed pulls (ms) */
  private readonly blockTimes: number[] = [];
  lastBlockTime: number | null = null;
  interrupted = false;
  /** Inputs dropped because of the limit or a full queue */
  dropped = 0;
  /** All inputs during the round, including dropped ones */
  presses = 0;
  startedAt: number | null = null;
  /** Waiting inputs, in the Shooting Gallery with their shot */
  private queue: (Shot | undefined)[] = [];
  private lastSendAt = Number.NEGATIVE_INFINITY;
  private sent = 0;
  private confirmed = 0;
  private failed = 0;
  private blockSeq = 0;
  private blocksInRound = 0;
  private lastDaaAt = performance.now();
  private displayedSeconds = Number.POSITIVE_INFINITY;
  private readonly offs: (() => void)[] = [];
  private readonly ticker: ReturnType<typeof setInterval>;
  /** Wakes the sender exactly when the minimum gap is over. With the 20 ms tick alone every pull would be 10 ms late on average. */
  private wake: ReturnType<typeof setTimeout> | null = null;
  private readonly watchdog: ReturnType<typeof setInterval>;
  private resolveDone!: (r: SprintResult) => void;
  readonly done: Promise<SprintResult>;

  constructor(
    private readonly chain: Chain,
    private readonly wallet: PullBuilder,
    private readonly lanes: LanePool,
    private readonly fee: bigint,
    private readonly commitment?: string,
  ) {
    this.window = roundWindow(chain.daa + COUNTDOWN_DAA);
    this.done = new Promise((resolve) => (this.resolveDone = resolve));
    this.offs.push(
      chain.on('daa', (d) => this.onDaa(d)),
      chain.on('block', (b) => this.onBlock(b)),
      chain.on('utxos', (u) => this.onUtxos(u)),
    );
    this.ticker = setInterval(() => this.pump(), 20);
    this.watchdog = setInterval(() => {
      if (performance.now() - this.lastDaaAt > STALL_MS) {
        this.interrupted = true;
        this.finish();
      }
    }, 1000);
  }

  /** 300 pulls have been sent. Rejected attempts do not count, or rejections would cost the player pulls. */
  private get capReached(): boolean {
    return this.sent - this.failed >= MAX_PULLS_PER_ROUND;
  }

  /** One input from the player (button, space bar, shot). A pull is sent as soon as the limit and the lanes allow. */
  input(shot?: Shot): InputResult {
    if (this.phase !== 'running') return 'ignored';
    this.presses++;
    if (this.capReached) return 'ignored';
    if (this.queue.length >= MAX_QUEUED) {
      this.dropped++;
      return 'full';
    }
    this.queue.push(shot);
    const before = this.sent;
    this.pump();
    return this.sent > before ? 'sent' : 'queued';
  }

  /** Waiting shots that are not a transaction yet (for the display) */
  get waitingShots(): readonly (Shot | undefined)[] {
    return this.queue;
  }

  private pump(): void {
    while (this.queue.length > 0 && this.phase === 'running') {
      if (this.capReached) {
        this.queue = [];
        return;
      }
      const now = performance.now();
      if (now - this.lastSendAt < MIN_PULL_INTERVAL_MS) {
        this.wakeAt(this.lastSendAt + MIN_PULL_INTERVAL_MS);
        return;
      }
      const lane = this.lanes.next(this.fee);
      if (!lane) return; // all lanes full: wait until a block makes room
      this.send(lane, this.queue.shift());
    }
  }

  private wakeAt(at: number): void {
    if (this.wake) return;
    this.wake = setTimeout(() => {
      this.wake = null;
      this.pump();
    }, Math.max(0, at - performance.now()));
  }

  private send(lane: Lane, shot?: Shot): void {
    let built;
    try {
      const payload = shot?.hunt ? blockHuntPayload(shot.hunt.hash, shot.hunt.kind === 'own') : shot?.huntMiss ? blockHuntPayload(null) : shot ? shotPayload(shot.points) : SPRINT_PULL_PAYLOAD;
      built = this.wallet.buildPull(lane.tip, this.fee, this.commitment ? `${payload}:${this.commitment}` : payload);
    } catch (err) {
      // Balance used up or an unexpected error: the lane rests until the next round
      lane.dead = true;
      lane.failures = MAX_LANE_FAILURES;
      if (!(err instanceof LaneExhaustedError)) console.error('[blocktug] building a pull', err);
      return;
    }
    const { tx, next } = built;
    const rec: PullRecord = { txId: tx.id, lane: lane.index, sentAt: performance.now(), ...(shot ? { shot } : {}) };
    this.pulls.push(rec);
    this.byTxId.set(rec.txId, rec);
    lane.tip = next;
    lane.inflight++;
    lane.pending++;
    this.sent++;
    this.lastSendAt = rec.sentAt;
    lane.queue = lane.queue
      .then(() => this.chain.submit(tx))
      .then(() => {
        rec.submittedAt = performance.now();
        lane.lastGood = next;
      })
      .catch((err: unknown) => {
        rec.error = errorText(err);
        this.failed++;
        // Children of the rejected pull in the queue fail along with it: one incident, not several
        if (!lane.dead) lane.failures++;
        lane.dead = true;
        lane.tip = lane.lastGood;
        console.warn('[blocktug] pull rejected', rec.error);
      })
      .finally(() => {
        lane.pending--;
        if (lane.dead && lane.pending === 0) this.revive(lane);
      });
  }

  /** After a rejection: the lane continues from the last accepted output, as long as it has not failed too often. */
  private revive(lane: Lane): void {
    if (lane.failures >= MAX_LANE_FAILURES || this.phase === 'done') return;
    lane.tip = lane.lastGood;
    // accepted but not yet confirmed pulls of this lane keep occupying the chain depth
    let open = 0;
    for (const p of this.pulls) if (p.lane === lane.index && p.submittedAt !== undefined && p.blockDaa === undefined) open++;
    lane.inflight = open;
    lane.dead = false;
    this.pump();
  }

  private confirm(rec: PullRecord, blockDaa: bigint, at: number, blockHash?: string): boolean {
    if (rec.blockDaa !== undefined || rec.error) return false;
    rec.blockDaa = blockDaa;
    if (blockHash) rec.blockHash = blockHash;
    rec.confirmedAt = at;
    this.confirmed++;
    const lane = this.lanes.lanes[rec.lane];
    if (lane && lane.inflight > 0) lane.inflight--;
    const blockTime = at - rec.sentAt;
    this.lastBlockTime = blockTime;
    this.blockTimes.push(blockTime);
    if (this.blockTimes.length > 40) this.blockTimes.shift();
    return true;
  }

  private onBlock(b: BlockNotice): void {
    let mine = 0;
    for (const id of b.txIds) {
      const rec = this.byTxId.get(id);
      if (rec && this.confirm(rec, b.daaScore, b.receivedAt, b.hash)) mine++;
    }
    if (this.phase === 'running') this.blocksInRound++;
    this.recentBlocks.push({ seq: this.blockSeq++, receivedAt: b.receivedAt, mine });
    if (this.recentBlocks.length > RECENT_BLOCKS) this.recentBlocks.shift();
    if (mine) this.pump();
  }

  /** Fallback in case a block notification is missing: acceptance via utxos-changed (DAA of the accepting block, rather later). */
  private onUtxos(u: UtxoNotice): void {
    const now = performance.now();
    let any = false;
    for (const added of u.added) {
      const rec = this.byTxId.get(added.txId);
      if (rec && added.blockDaaScore > 0n && this.confirm(rec, added.blockDaaScore, now)) any = true;
    }
    if (any) this.pump();
  }

  private onDaa(daa: bigint): void {
    this.lastDaaAt = performance.now();
    if (this.phase === 'countdown' && daa >= this.window.start) {
      this.phase = 'running';
      this.startedAt = this.lastDaaAt;
      this.displayedSeconds = Number.POSITIVE_INFINITY;
    }
    if (this.phase === 'running' && daa >= this.window.end) {
      this.phase = 'grace';
      this.queue = [];
    }
    if (this.phase === 'grace' && daa >= this.window.graceEnd + SETTLE_DAA) this.finish();
  }

  private finish(): void {
    if (this.phase === 'done') return;
    this.phase = 'done';
    clearInterval(this.ticker);
    clearInterval(this.watchdog);
    if (this.wake) clearTimeout(this.wake);
    for (const off of this.offs) off();
    const score = scoreRound(this.pulls, this.window);
    const submitted = this.pulls.filter((p) => !p.error).length;
    this.resolveDone({
      score,
      window: this.window,
      interrupted: this.interrupted,
      feesSompi: this.fee * BigInt(submitted),
      // Copy: node answers that arrive after scoring no longer change the log
      pulls: this.pulls.map((p) => ({ ...p })),
      presses: this.presses,
      startedAt: this.startedAt,
      blocksSeen: this.blocksInRound,
    });
  }

  /** Aborts the round (e.g. when leaving the page). */
  abort(): void {
    this.interrupted = true;
    this.finish();
  }

  /** Interim state for the display. */
  stats(daa: bigint, daaPerSecond: number) {
    const w = this.window;
    const countdown = this.phase === 'countdown';
    if (countdown || this.phase === 'running') {
      const target = countdown ? w.start : w.end;
      // Interpolate brief gaps for the display. Only a chain event can end the phase.
      const elapsed = Math.min(1, (performance.now() - this.lastDaaAt) / 1000);
      const seconds = Math.max(1, Math.ceil(Number(target - daa) / daaPerSecond - elapsed));
      this.displayedSeconds = Math.min(this.displayedSeconds, seconds);
    }
    return {
      phase: this.phase,
      counted: liveCount(this.pulls, w),
      sent: this.sent,
      confirmed: this.confirmed,
      inflight: Math.max(0, this.sent - this.confirmed - this.failed),
      failed: this.failed,
      progress: roundProgress(daa, w),
      countdownSeconds: countdown ? this.displayedSeconds : 0,
      secondsLeft: this.phase === 'running' ? this.displayedSeconds : 0,
      lastBlockTime: this.lastBlockTime,
      medianBlockTime: percentile(this.blockTimes, 50),
      capReached: this.capReached,
      activeLanes: this.lanes.active(this.fee),
    };
  }
}

export type RoundStats = ReturnType<SprintRound['stats']>;
