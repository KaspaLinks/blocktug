// Block band of the Reflex pad (ADR 0041): the network's blocks run by on a time axis.
// Blocks made while the player reacted light up yellow; the tap appears as a marker and
// the block that took the tap's transaction lights up teal, so the gap is visible.
// On Mainnet the same transaction often lands in several parallel blocks. Only the first one
// counts (that is the time shown); later ones get a teal outline.
import type { BlockNotice, Chain } from '../chain/chainWatcher';
import type { ReflexRound, ReflexTry } from '../game/reflexRound';
import { formatMs } from '../lib/format';

/** How much time the band shows across its width */
const WINDOW_MS = 4200;
const HEIGHT = 86;
/** After a tap the band stands still this long, then catches up */
const FREEZE_MS = 900;
const CATCH_UP = 1.8;
/** One column of the band: about one block interval at 10 blocks per second */
const SLOT_MS = 100;
/** Blocks per column at most; more in one column are rare and left out */
const MAX_STACK = 3;

const COLORS = {
  strip: 'rgba(0,0,0,.28)',
  block: 'rgba(255,255,255,.42)',
  reaction: '#f2b632',
  mine: '#49eacb',
  text: 'rgba(255,255,255,.92)',
  dim: 'rgba(255,255,255,.6)',
};

interface SeenBlock {
  at: number;
  txIds: string[];
}

export class ReflexBand {
  private readonly ctx: CanvasRenderingContext2D;
  private width = 320;
  private readonly blocks: SeenBlock[] = [];
  private readonly offBlock: () => void;
  private readonly offRound: () => void;
  private readonly ro: ResizeObserver;
  private raf = 0;
  /** How far the band's clock lags behind real time (freeze and catch-up) */
  private lag = 0;
  private frozenUntil = 0;
  private lastFrame = performance.now();
  private seenTries = 0;
  private readonly reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly round: ReflexRound,
    chain: Chain,
  ) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas not available');
    this.ctx = ctx;
    this.resize();
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas);
    this.offBlock = chain.on('block', (b: BlockNotice) => {
      this.blocks.push({ at: b.receivedAt, txIds: b.txIds });
      if (this.blocks.length > 160) this.blocks.splice(0, this.blocks.length - 160);
    });
    this.offRound = round.subscribe(() => {
      // A new valid tap: hold the picture for a moment
      if (round.tries.length > this.seenTries) {
        this.seenTries = round.tries.length;
        const last = round.tries[round.tries.length - 1];
        if (last?.tapAt != null && !this.reduceMotion) this.frozenUntil = performance.now() + FREEZE_MS;
      }
    });
    const frame = (t: number) => {
      this.draw(t);
      this.raf = requestAnimationFrame(frame);
    };
    this.raf = requestAnimationFrame(frame);
  }

  private resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    this.width = this.canvas.clientWidth || 320;
    this.canvas.width = Math.round(this.width * dpr);
    this.canvas.height = Math.round(HEIGHT * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  /** The band's clock: stands still during a freeze, then runs faster until it is back in time. */
  private clock(now: number): number {
    const dt = now - this.lastFrame;
    this.lastFrame = now;
    if (now < this.frozenUntil) this.lag += dt;
    else if (this.lag > 0) this.lag = Math.max(0, this.lag - dt * (CATCH_UP - 1));
    return now - this.lag;
  }

  private draw(now: number): void {
    const ctx = this.ctx;
    const w = this.width;
    const t = this.clock(now);
    const right = w - 14;
    const px = (right - 10) / WINDOW_MS;
    const xOf = (at: number) => right - (t - at) * px;
    // Blocks go into time columns of SLOT_MS; blocks in the same column stack up. Fixed columns
    // keep neighbours from overlapping however the blocks arrive.
    const slotPx = SLOT_MS * px;
    const size = clamp(Math.floor(slotPx * 0.7), 4, 12);
    const base = HEIGHT - 30;
    ctx.clearRect(0, 0, w, HEIGHT);
    ctx.fillStyle = COLORS.strip;
    roundRect(ctx, 0, 0, w, HEIGHT, 12);
    ctx.fill();

    const last = [...this.round.tries].reverse().find((x) => x.tapAt !== null) as ReflexTry | undefined;
    const mine = new Set(this.round.tries.map((x) => x.txId).filter((id): id is string => id !== null));
    const stacks = new Map<number, number>();
    /** Taps already seen in an earlier block (blocks are kept in arrival order) */
    const seen = new Set<string>();
    let mineBlock: { x: number; y: number } | null = null;
    for (const b of this.blocks) {
      if (b.at > t) continue;
      const ids = b.txIds.filter((id) => mine.has(id));
      const first = ids.some((id) => !seen.has(id));
      const firstForLast = !!last?.txId && ids.includes(last.txId) && !seen.has(last.txId);
      for (const id of ids) seen.add(id);
      const slot = Math.floor(b.at / SLOT_MS);
      const x = xOf((slot + 0.5) * SLOT_MS);
      if (x < -size) continue;
      const level = stacks.get(slot) ?? 0;
      stacks.set(slot, level + 1);
      if (level >= MAX_STACK) continue;
      const y = base - size - level * (size + 2);
      const duringReaction = last && last.signalAt !== null && last.tapAt !== null && b.at >= last.signalAt && b.at <= last.tapAt;
      if (ids.length && !first) {
        // The same tap again, in a parallel block
        ctx.strokeStyle = COLORS.mine;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(x - size / 2 + 0.75, y + 0.75, size - 1.5, size - 1.5);
        continue;
      }
      ctx.fillStyle = first ? COLORS.mine : duringReaction ? COLORS.reaction : COLORS.block;
      if (first) {
        ctx.shadowColor = COLORS.mine;
        ctx.shadowBlur = 12;
      }
      ctx.fillRect(x - size / 2, y, size, size);
      ctx.shadowBlur = 0;
      if (firstForLast) mineBlock = { x, y };
    }

    ctx.font = '600 11px system-ui, -apple-system, sans-serif';
    ctx.textBaseline = 'alphabetic';
    if (last && last.signalAt !== null && last.tapAt !== null) {
      const xs = xOf(last.signalAt);
      const xt = xOf(last.tapAt);
      if (xt > 0) {
        // The reaction: from green to the tap
        ctx.strokeStyle = COLORS.reaction;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(Math.max(2, xs), base + 6);
        ctx.lineTo(xt, base + 6);
        ctx.stroke();
        ctx.fillStyle = COLORS.reaction;
        ctx.textAlign = 'center';
        const blocks = last.blocksDuring === 1 ? '1 block' : `${last.blocksDuring} blocks`;
        ctx.fillText(`you: ${last.reactionMs ?? 0} ms · ${blocks}`, clamp((xs + xt) / 2, 70, w - 70), base + 20);
        // The tap
        ctx.fillStyle = COLORS.mine;
        ctx.beginPath();
        ctx.moveTo(xt, base + 1);
        ctx.lineTo(xt + 5, base + 6);
        ctx.lineTo(xt, base + 11);
        ctx.lineTo(xt - 5, base + 6);
        ctx.closePath();
        ctx.fill();
      }
      if (mineBlock && last.blockMs !== null) {
        if (xt > 0) {
          // From the tap up to the block that took it; once the tap has run off the band, only the label stays
          ctx.strokeStyle = COLORS.mine;
          ctx.lineWidth = 1.5;
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.moveTo(xt, base + 1);
          ctx.quadraticCurveTo((xt + mineBlock.x) / 2, mineBlock.y - 14, mineBlock.x, mineBlock.y);
          ctx.stroke();
          ctx.setLineDash([]);
        }
        ctx.fillStyle = COLORS.mine;
        ctx.textAlign = 'center';
        ctx.fillText(`Kaspa: ${formatMs(last.blockMs)}`, clamp(mineBlock.x, 50, w - 50), Math.max(12, mineBlock.y - 6));
      } else if (last.txId && last.blockMs === null && xt > 0) {
        ctx.fillStyle = COLORS.dim;
        ctx.textAlign = 'center';
        ctx.fillText('on its way …', clamp(xt, 45, w - 45), 14);
      }
    }
    ctx.textAlign = 'left';
    ctx.fillStyle = COLORS.dim;
    ctx.fillText('Kaspa blocks', 10, 14);
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
    this.offBlock();
    this.offRound();
    this.ro.disconnect();
  }
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
