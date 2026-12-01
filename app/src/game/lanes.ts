// Lanes (ADR 0013): every lane is a chain of pulls. Per lane at most `chainDepth` pulls in flight
// that are not in a block yet. New pulls go round-robin to the next free lane.
import { MIN_LANE_SOMPI } from '../config';

/** After this many rejections in a round a lane rests until the next round. */
export const MAX_LANE_FAILURES = 3;
import type { Utxo } from '../wallet/sessionWallet';

export interface Lane {
  index: number;
  /** Output the lane's next pull starts from. */
  tip: Utxo;
  /** Last output whose transaction the node accepted. */
  lastGood: Utxo;
  /** Sent, but not in a block yet. */
  inflight: number;
  /**
   * The lane rests. After a rejection only until its queue is empty; then it continues from `lastGood`.
   * After `MAX_LANE_FAILURES` rejections or an error while building, it rests until the next round.
   */
  dead: boolean;
  /** Rejections in this round (one per incident, not per rejected child) */
  failures: number;
  /** Pulls in the queue that have not reached the node yet */
  pending: number;
  /** Per lane, hand pulls to the node strictly one after another, or a child would arrive before its parent. */
  queue: Promise<void>;
}

export class LanePool {
  readonly lanes: Lane[];
  private cursor = 0;

  constructor(
    utxos: readonly Utxo[],
    readonly chainDepth: number,
    /** Smallest amount a pull may leave in a lane: MIN_LANE_SOMPI, or a gift's floor (ADR 0040). */
    readonly minLane: bigint = MIN_LANE_SOMPI,
  ) {
    this.lanes = utxos.map((tip, index) => ({
      index,
      tip,
      lastGood: tip,
      inflight: 0,
      dead: false,
      failures: 0,
      pending: 0,
      queue: Promise.resolve(),
    }));
  }

  /** Can this lane still pay for a pull at this fee? */
  canPay(lane: Lane, fee: bigint): boolean {
    return lane.tip.amount - fee >= this.minLane;
  }

  /** Next lane with a free place in its chain (round-robin), or `null`. */
  next(fee: bigint): Lane | null {
    const n = this.lanes.length;
    for (let j = 0; j < n; j++) {
      const lane = this.lanes[(this.cursor + j) % n];
      if (lane && !lane.dead && lane.inflight < this.chainDepth && this.canPay(lane, fee)) {
        this.cursor = (this.cursor + j + 1) % n;
        return lane;
      }
    }
    return null;
  }

  /** Lanes that can pull right now: not resting and with balance for a pull. */
  active(fee: bigint): number {
    return this.lanes.filter((l) => !l.dead && this.canPay(l, fee)).length;
  }

  /** Lanes that can still pay for at least one pull. */
  usable(fee: bigint): number {
    return this.lanes.filter((l) => this.canPay(l, fee)).length;
  }

  /** How many pulls the balance of all lanes still allows. */
  remainingPulls(fee: bigint): number {
    if (fee <= 0n) return 0;
    let total = 0n;
    for (const lane of this.lanes) {
      const spendable = lane.tip.amount - this.minLane;
      if (spendable >= fee) total += spendable / fee;
    }
    return Number(total);
  }

  /** The top speed depends on the number of lanes that can pull at the same time. */
  get size(): number {
    return this.lanes.length;
  }
}
