// Game view of Block Hunt (ADR 0042): every block the node reports flies across the field as a target.
// A tap is a shot and a transaction. The hit shows at once, the points count once the shot is in a block,
// and the block that took a hit flies by as the player's own target.
import { MAX_PULLS_PER_ROUND } from '../config';
import { count, formatMs, formatNumber } from '../lib/format';
import type { BlockNotice, Chain } from '../chain/chainWatcher';
import type { LastResult } from '../game/game';
import { HUNT_H, HUNT_POINTS, HUNT_W, HuntField, holdsOwnHit, huntShot, targetPos, type HuntTarget } from '../game/blockHunt';
import type { PullRecord, Shot, SprintRound } from '../game/sprintRound';
import { countdownNumber, roundCountdown } from './roundIntro';

const SKIP_AFTER_MS = 1000;
/** What was on screen a moment before the tap still counts (a finger needs longer than a mouse) */
const LOOKBACK_S = { mouse: 0.05, touch: 0.1 } as const;
const GUN = { x: HUNT_W / 2, y: HUNT_H + 20 };

const COLORS = {
  bg: '#0b1215',
  grid: 'rgba(73,234,203,.07)',
  block: '#5b6b70',
  blockEdge: '#80959b',
  own: '#49eacb',
  golden: '#f2b632',
  text: '#0b1215',
  white: '#ffffff',
  dim: 'rgba(255,255,255,.55)',
  accent: '#49eacb',
  miss: '#ff8a7a',
};

interface Pop {
  x: number;
  y: number;
  text: string;
  sub: string;
  color: string;
  born: number;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  born: number;
  color: string;
}

/** A shot until its transaction is in a block (or failed) */
interface Pending {
  shot: Shot;
  x: number;
  y: number;
  rec: PullRecord | null;
  settled: boolean;
}

export function describeBlockHuntFinale(r: LastResult): { win: boolean; title: string; sub: string } {
  const h = r.hunt;
  if (r.interrupted || !h) return { win: false, title: 'Round interrupted', sub: 'The connection dropped. The round does not count for the leaderboard.' };
  const pts = count(h.score.points, 'point', 'points');
  const blocks = `${formatNumber(r.blocksSeen ?? 0)} blocks flew by`;
  if (h.isNewBest && h.previousBest !== null) return { win: true, title: 'New personal best!', sub: `${pts}, ${formatNumber(h.score.points - h.previousBest)} more than before.` };
  if (h.isNewBest) return { win: true, title: 'First personal best!', sub: `${pts}. ${blocks}.` };
  if (h.score.points <= 0) return { win: false, title: 'No hits', sub: `${blocks}. Tap the squares as they pass.` };
  return { win: false, title: 'Round over', sub: `${pts}. ${blocks}.` };
}

export class BlockHuntView {
  private readonly el: HTMLElement;
  private readonly refs: Record<string, HTMLElement> = {};
  private readonly canvas: HTMLCanvasElement;
  private ctx!: CanvasRenderingContext2D;
  private readonly field = new HuntField();
  private readonly t0 = performance.now();
  private raf = 0;
  private destroyed = false;
  private pullIndex = 0;
  private readonly pending: Pending[] = [];
  private pops: Pop[] = [];
  private sparks: Spark[] = [];
  private tracers: { x: number; y: number; born: number; hit: boolean }[] = [];
  private pointer: { x: number; y: number; mouse: boolean } | null = null;
  private blocksInRound = 0;
  private readonly arrivals: number[] = [];
  private finaleState: { done: () => void; startedAt: number } | null = null;
  private readonly cleanup: (() => void)[] = [];
  private lastFrame = performance.now();

  constructor(
    host: HTMLElement,
    private readonly round: SprintRound,
    private readonly chain: Chain,
    best: number | null,
  ) {
    host.innerHTML = `
      <section class="round gallery hunt" data-phase="countdown" aria-label="Block Hunt">
        <div class="scoreline">
          <div class="side me"><span class="label">Points</span><span class="num" data-r="points">0</span></div>
          <div class="clock"><span class="num" data-r="clock">–</span><span class="label" data-r="clockLabel">seconds</span></div>
          <div class="side ghost"><span class="label">Your best</span><span class="num" data-r="best">${best === null ? '–' : formatNumber(best)}</span></div>
        </div>
        <div class="g-stage">
          <canvas class="g-canvas" aria-label="Block Hunt: tap the Kaspa blocks as they fly by"></canvas>
          ${roundCountdown(round.stats(chain.daa, chain.daaPerSecond()).countdownSeconds)}
          <div class="finale" data-r="finale" hidden><p class="finale-title" data-r="finaleTitle" aria-live="assertive"></p></div>
        </div>
        <p class="phase" data-r="phase" aria-live="polite"></p>
        <dl class="stats">
          <div><dt>Blocks</dt><dd data-r="blocks">0</dd></div>
          <div><dt>Shots</dt><dd data-r="shots">0</dd></div>
          <div><dt>Hits</dt><dd data-r="hits">0</dd></div>
          <div><dt>To a block</dt><dd data-r="blocktime">–</dd></div>
        </dl>
        <p class="hint">Every square is a real Kaspa block, about ten per second. Every tap is a shot and a transaction. A block ${HUNT_POINTS.block} point, a block that carries one of your hits ${HUNT_POINTS.own}, a golden block (hash starts with 00) ${HUNT_POINTS.golden}. Points count once your shot is in a block. At most 10 shots per second, ${formatNumber(MAX_PULLS_PER_ROUND)} per round.</p>
      </section>`;
    this.el = host.querySelector('.hunt') as HTMLElement;
    for (const node of this.el.querySelectorAll<HTMLElement>('[data-r]')) this.refs[node.dataset.r as string] = node;
    this.canvas = this.el.querySelector('.g-canvas') as HTMLCanvasElement;
    this.resize();

    const onDown = (e: PointerEvent) => {
      e.preventDefault();
      const p = this.toField(e);
      this.pointer = { ...p, mouse: e.pointerType === 'mouse' };
      if (this.finaleState) this.trySkip();
      else this.fire(p.x, p.y, e.timeStamp, e.pointerType !== 'mouse');
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') this.pointer = { ...this.toField(e), mouse: true };
    };
    const onLeave = () => {
      if (this.pointer?.mouse) this.pointer = null;
    };
    const finale = this.refs.finale as HTMLElement;
    const onFinaleTap = () => this.trySkip();
    this.canvas.addEventListener('pointerdown', onDown);
    this.canvas.addEventListener('pointermove', onMove);
    this.canvas.addEventListener('pointerleave', onLeave);
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    finale.addEventListener('pointerdown', onFinaleTap);
    const offBlock = chain.on('block', (b) => this.onBlock(b));
    const ro = new ResizeObserver(() => this.resize());
    ro.observe(this.canvas);
    this.cleanup.push(
      () => this.canvas.removeEventListener('pointerdown', onDown),
      () => this.canvas.removeEventListener('pointermove', onMove),
      () => this.canvas.removeEventListener('pointerleave', onLeave),
      () => finale.removeEventListener('pointerdown', onFinaleTap),
      offBlock,
      () => ro.disconnect(),
    );
    this.raf = requestAnimationFrame((t) => this.frame(t));
    // Dev server: the field for checking from outside, like window.__blocktugGallery
    if (import.meta.env.DEV) (window as unknown as { __blocktugHunt?: BlockHuntView }).__blocktugHunt = this;
  }

  /** Dev server and tests only: field and game time, for targeted shooting */
  get debug(): { field: HuntField; time: number; canvas: HTMLCanvasElement } {
    return { field: this.field, time: this.time(), canvas: this.canvas };
  }

  private time(now = performance.now()): number {
    return (now - this.t0) / 1000;
  }

  private toField(e: PointerEvent): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    return { x: ((e.clientX - rect.left) / rect.width) * HUNT_W, y: ((e.clientY - rect.top) / rect.height) * HUNT_H };
  }

  private resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const cssW = this.canvas.clientWidth || this.canvas.parentElement?.clientWidth || 320;
    const cssH = (cssW * HUNT_H) / HUNT_W;
    this.canvas.width = Math.round(cssW * dpr);
    this.canvas.height = Math.round(cssH * dpr);
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas not available');
    const scale = (cssW * dpr) / HUNT_W;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    this.ctx = ctx;
  }

  /** Every block with a hash becomes a target; one holding one of our hits is our own. */
  private onBlock(b: BlockNotice): void {
    if (!b.hash || this.destroyed) return;
    this.syncTxIds();
    const own = holdsOwnHit(b.txIds, this.round.pulls);
    this.field.add(b.hash, this.time(b.receivedAt), own);
    this.arrivals.push(b.receivedAt);
    if (this.round.phase === 'running') this.blocksInRound++;
  }

  private syncTxIds(): void {
    const pulls = this.round.pulls;
    for (; this.pullIndex < pulls.length; this.pullIndex++) {
      const rec = pulls[this.pullIndex];
      if (!rec) continue;
      const p = this.pending.find((x) => x.shot === rec.shot && x.rec === null);
      if (p) p.rec = rec;
    }
  }

  /** `at`: time of the tap (event.timeStamp). What was on screen a moment earlier also counts. */
  private fire(x: number, y: number, at = performance.now(), touch = false): void {
    if (this.round.phase !== 'running') {
      if (this.round.phase === 'countdown') this.pop(x, y, 'Not yet', '', COLORS.white);
      return;
    }
    const now = performance.now();
    const time = this.time(at > 0 && at <= now ? at : now);
    const target = this.field.hitTest(x, y, time) ?? this.field.hitTest(x, y, time - (touch ? LOOKBACK_S.touch : LOOKBACK_S.mouse));
    const shot = huntShot(target, x, y, time);
    const res = this.round.input(shot);
    if (res === 'full') {
      this.pop(x, y, 'Too fast', '', '#ffd9a0');
      return;
    }
    if (res === 'ignored') return;
    this.tracers.push({ x, y, born: now, hit: target !== null });
    if (target) {
      target.hitAt = time;
      const color = target.kind === 'golden' ? COLORS.golden : target.kind === 'own' ? COLORS.own : COLORS.white;
      this.burst(x, y, target.kind === 'golden' ? 26 : 12, color);
      this.pending.push({ shot, x, y, rec: null, settled: false });
      this.pop(x, y, `+${shot.points}`, 'in a block soon', color);
    } else {
      this.burst(x, y, 4, COLORS.miss);
    }
    this.syncTxIds();
  }

  /** Hits whose transaction is now in a block (or failed) get their final label. */
  private settle(): void {
    this.syncTxIds();
    const w = this.round.window;
    for (const p of this.pending) {
      if (p.settled || !p.rec) continue;
      if (p.rec.error) {
        p.settled = true;
        this.pop(p.x, p.y - 18, 'rejected', '', COLORS.miss);
      } else if (p.rec.blockDaa !== undefined) {
        p.settled = true;
        const counts = p.rec.blockDaa >= w.start && p.rec.blockDaa < w.graceEnd;
        this.pop(p.x, p.y - 18, counts ? `+${p.shot.points} ✓` : 'too late', counts ? `in a block after ${formatMs(p.rec.blockDaa !== undefined && p.rec.confirmedAt !== undefined ? p.rec.confirmedAt - p.rec.sentAt : null)}` : '', counts ? COLORS.own : COLORS.dim);
      }
    }
  }

  private pop(x: number, y: number, text: string, sub: string, color: string): void {
    this.pops.push({ x, y, text, sub, color, born: performance.now() });
    if (this.pops.length > 24) this.pops.shift();
  }

  private burst(x: number, y: number, n: number, color: string): void {
    const now = performance.now();
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.4;
      const v = 60 + Math.random() * 120;
      this.sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, born: now, color });
    }
    if (this.sparks.length > 240) this.sparks.splice(0, this.sparks.length - 240);
  }

  finale(result: LastResult): Promise<void> {
    if (this.destroyed) return Promise.resolve();
    const { win, title, sub } = describeBlockHuntFinale(result);
    const overlay = this.refs.finale as HTMLElement;
    overlay.dataset.outcome = win ? 'win' : 'none';
    overlay.hidden = false;
    this.text('finaleTitle', title);
    this.text('phase', sub);
    if (result.hunt) this.text('points', formatNumber(result.hunt.score.points));
    this.el.dataset.phase = 'finale';
    if (win) for (let i = 0; i < 6; i++) this.burst(120 + i * 96, 140 + (i % 2) * 40, 16, i % 2 ? COLORS.golden : COLORS.accent);
    if (this.raf === 0) this.raf = requestAnimationFrame((n) => this.frame(n));
    return new Promise((resolve) => {
      const timers: ReturnType<typeof setTimeout>[] = [];
      const done = () => {
        if (!this.finaleState) return;
        this.finaleState = null;
        for (const t of timers) clearTimeout(t);
        resolve();
      };
      this.finaleState = { done, startedAt: performance.now() };
      timers.push(
        setTimeout(done, win ? 3200 : 2600),
        setTimeout(() => {
          if (this.finaleState) this.el.dataset.skippable = '';
        }, SKIP_AFTER_MS),
      );
    });
  }

  private trySkip(): void {
    const f = this.finaleState;
    if (f && performance.now() - f.startedAt >= SKIP_AFTER_MS) f.done();
  }

  destroy(): void {
    this.destroyed = true;
    this.finaleState?.done();
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    for (const fn of this.cleanup) fn();
  }

  private text(ref: string, value: string): void {
    const node = this.refs[ref];
    if (node && node.textContent !== value) node.textContent = value;
  }

  private frame(now: number): void {
    if (this.destroyed) return;
    const dt = Math.min(0.05, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    const clock = performance.now();
    const time = this.time(clock);
    this.field.prune(time);
    this.settle();
    while (this.arrivals.length && clock - (this.arrivals[0] ?? clock) > 1000) this.arrivals.shift();
    if (!this.finaleState) this.updateText();
    this.draw(clock, time, dt);
    const running = this.round.phase !== 'done' || this.finaleState !== null;
    this.raf = running ? requestAnimationFrame((n) => this.frame(n)) : 0;
  }

  private updateText(): void {
    const s = this.round.stats(this.chain.daa, this.chain.daaPerSecond());
    const w = this.round.window;
    let points = 0;
    let hits = 0;
    for (const p of this.round.pulls) {
      if (!p.shot || p.shot.points <= 0 || p.error || p.blockDaa === undefined || p.blockDaa < w.start || p.blockDaa >= w.graceEnd) continue;
      points += p.shot.points;
      hits++;
    }
    this.text('points', formatNumber(points));
    this.text('blocks', formatNumber(this.blocksInRound));
    this.text('shots', formatNumber(s.sent));
    this.text('hits', formatNumber(hits));
    this.text('blocktime', s.medianBlockTime == null ? '–' : formatMs(s.medianBlockTime));
    if (s.phase === 'countdown') {
      this.text('countdown', countdownNumber(s.countdownSeconds));
      this.el.dataset.phase = 'countdown';
    } else if (s.phase === 'running') {
      this.text('clock', String(Math.ceil(s.secondsLeft)));
      this.text('clockLabel', 'seconds');
      this.text('phase', s.capReached ? `${formatNumber(MAX_PULLS_PER_ROUND)} shots fired. That is all for this round.` : 'Shoot the blocks!');
      this.el.dataset.phase = 'running';
    } else {
      this.text('clock', '0');
      this.text('clockLabel', "time's up");
      this.text('phase', "Time's up! Your last shots are landing in blocks …");
      this.el.dataset.phase = 'grace';
    }
  }

  // ---------- Drawing (field units 720 × 480) ----------

  private draw(now: number, time: number, dt: number): void {
    const ctx = this.ctx;
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, HUNT_W, HUNT_H);
    // The grid drifts left like the blocks, so the field feels like a time axis
    ctx.strokeStyle = COLORS.grid;
    ctx.lineWidth = 1;
    const shift = (time * 60) % 60;
    for (let x = HUNT_W - shift; x > -60; x -= 60) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, HUNT_H);
      ctx.stroke();
    }
    ctx.font = '600 13px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = COLORS.dim;
    ctx.fillText(`Kaspa blocks · ${formatNumber(this.arrivals.length)} in the last second`, 14, 24);

    for (const t of this.field.targets) this.drawTarget(ctx, t, time);
    this.drawTracers(ctx, now);
    this.drawGun(ctx);
    this.drawSparks(ctx, now, dt);
    this.drawPops(ctx, now);
    this.drawCrosshair(ctx);
  }

  private drawTarget(ctx: CanvasRenderingContext2D, t: HuntTarget, time: number): void {
    const hitAt = t.hitAt;
    const pos = targetPos(t, hitAt ?? time);
    if (!pos) return;
    const s = t.size;
    const fill = t.kind === 'golden' ? COLORS.golden : t.kind === 'own' ? COLORS.own : COLORS.block;
    ctx.save();
    ctx.translate(pos.x, pos.y);
    if (hitAt !== null) {
      // Hit: the block bursts and fades where it was
      const k = Math.min(1, (time - hitAt) / 0.5);
      ctx.globalAlpha = 1 - k;
      ctx.scale(1 + k * 0.8, 1 + k * 0.8);
    }
    if (t.kind !== 'block') {
      ctx.shadowColor = fill;
      ctx.shadowBlur = t.kind === 'golden' ? 18 : 10;
    }
    ctx.fillStyle = fill;
    roundRect(ctx, -s / 2, -s / 2, s, s, 7);
    ctx.fill();
    ctx.shadowBlur = 0;
    if (t.kind === 'block') {
      ctx.strokeStyle = COLORS.blockEdge;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.fillStyle = COLORS.text;
    ctx.font = '700 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(t.hash.slice(0, 4), 0, 1);
    if (t.kind === 'own' && hitAt === null) {
      ctx.fillStyle = COLORS.own;
      ctx.font = '700 10px system-ui, -apple-system, sans-serif';
      ctx.fillText('your hit', 0, -s / 2 - 9);
    }
    ctx.restore();
  }

  private drawTracers(ctx: CanvasRenderingContext2D, now: number): void {
    this.tracers = this.tracers.filter((tr) => now - tr.born < 160);
    for (const tr of this.tracers) {
      const k = (now - tr.born) / 160;
      ctx.strokeStyle = tr.hit ? `rgba(255,255,255,${0.8 * (1 - k)})` : `rgba(255,138,122,${0.6 * (1 - k)})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(GUN.x, GUN.y - 34);
      ctx.lineTo(tr.x, tr.y);
      ctx.stroke();
    }
  }

  private drawGun(ctx: CanvasRenderingContext2D): void {
    const aim = this.pointer ?? { x: HUNT_W / 2, y: 200 };
    const angle = Math.atan2(aim.y - GUN.y, aim.x - GUN.x);
    ctx.save();
    ctx.translate(GUN.x, GUN.y);
    ctx.rotate(angle);
    ctx.fillStyle = '#2b3a3f';
    roundRect(ctx, 0, -9, 62, 18, 6);
    ctx.fill();
    ctx.fillStyle = COLORS.accent;
    ctx.fillRect(52, -9, 10, 18);
    ctx.restore();
    ctx.fillStyle = '#1b2629';
    ctx.beginPath();
    ctx.arc(GUN.x, GUN.y, 30, Math.PI, 0);
    ctx.fill();
  }

  private drawSparks(ctx: CanvasRenderingContext2D, now: number, dt: number): void {
    this.sparks = this.sparks.filter((p) => now - p.born < 600);
    for (const p of this.sparks) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 260 * dt;
      ctx.globalAlpha = 1 - (now - p.born) / 600;
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - 2, p.y - 2, 4, 4);
    }
    ctx.globalAlpha = 1;
  }

  private drawPops(ctx: CanvasRenderingContext2D, now: number): void {
    this.pops = this.pops.filter((p) => now - p.born < 1400);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    for (const p of this.pops) {
      const k = (now - p.born) / 1400;
      ctx.globalAlpha = 1 - k * k;
      const y = p.y - 26 - k * 22;
      ctx.fillStyle = p.color;
      ctx.font = '800 18px system-ui, -apple-system, sans-serif';
      ctx.fillText(p.text, p.x, y);
      if (p.sub) {
        ctx.font = '600 11px system-ui, -apple-system, sans-serif';
        ctx.fillStyle = COLORS.dim;
        ctx.fillText(p.sub, p.x, y + 15);
      }
    }
    ctx.globalAlpha = 1;
  }

  private drawCrosshair(ctx: CanvasRenderingContext2D): void {
    const p = this.pointer;
    if (!p?.mouse) return;
    ctx.strokeStyle = 'rgba(255,255,255,.85)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 14, 0, Math.PI * 2);
    ctx.moveTo(p.x - 22, p.y);
    ctx.lineTo(p.x - 8, p.y);
    ctx.moveTo(p.x + 8, p.y);
    ctx.lineTo(p.x + 22, p.y);
    ctx.moveTo(p.x, p.y - 22);
    ctx.lineTo(p.x, p.y - 8);
    ctx.moveTo(p.x, p.y + 8);
    ctx.lineTo(p.x, p.y + 22);
    ctx.stroke();
  }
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
