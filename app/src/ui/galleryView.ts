// Game view of the Shooting Gallery (ADR 0020): a fairground booth on a 2D canvas.
// Every click is a shot and thus a transaction. The cork flies until the transaction is in a block;
// only then does the target flip over and the points appear. The chaser lights on the awning blink with every Kaspa block.
import { CHAIN_DEPTH, MAX_PULLS_PER_ROUND } from '../config';
import { count, formatMs, formatNumber } from '../lib/format';
import type { BlockNotice, Chain } from '../chain/chainWatcher';
import type { LastResult } from '../game/game';
import { AIM_LOOKBACK_S, FIELD_H, FIELD_W, GalleryField, ROWS, RING_POINTS, shotFrom, type Target } from '../game/gallery';
import type { PullRecord, Shot, SprintRound } from '../game/sprintRound';
import { countdownNumber, roundCountdown } from './roundIntro';

const SKIP_AFTER_MS = 1000;
const AWNING_H = 64;
const BULB_Y = 80;
const BULBS = 19;
const COUNTER_Y = 416;
const MUZZLE_PIVOT = { x: FIELD_W / 2, y: FIELD_H + 26 };
const BARREL = 118;
/** The cork's approach: after 0.35 s it is almost at the target; the last bit waits for the block. */
const FLIGHT_TAU = 0.11;

const COLORS = {
  red: '#cf3a2e',
  redDark: '#9e2a21',
  cream: '#f6ead2',
  gold: '#f2b632',
  wallTop: '#4d1222',
  wallBottom: '#21070e',
  woodLight: '#b98148',
  wood: '#7a4a22',
  woodDark: '#4e2d12',
  brass: '#d8b25a',
  brassDark: '#8c6a24',
  cork: '#d9b382',
  corkDark: '#a97f4c',
  ink: '#1a0a0e',
  bulb: '#ffd27a',
  accent: '#49eacb',
};

type FlightState = 'flying' | 'hit' | 'miss' | 'failed';

interface Flight {
  shot: Shot;
  rec: PullRecord | null;
  /** performance.now() at the click */
  firedAt: number;
  from: { x: number; y: number };
  state: FlightState;
  /** performance.now() when the block or the rejection came */
  doneAt: number | null;
}

interface Pop {
  x: number;
  y: number;
  text: string;
  sub: string;
  born: number;
  color: string;
  /** Misses: only faint until in a block */
  quiet?: boolean;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  born: number;
  life: number;
  color: string;
  size: number;
}

interface Hole {
  dx: number;
  dy: number;
  shot: Shot;
}

/** Heading and subtitle of the finale in the Shooting Gallery. */
export function describeGalleryFinale(r: LastResult): { win: boolean; title: string; sub: string } {
  const g = r.gallery;
  if (r.interrupted || !g) return { win: false, title: 'Round interrupted', sub: 'The connection dropped. The round does not count for the leaderboard.' };
  const pts = count(g.score.points, 'point', 'points');
  const hits = count(g.score.hits, 'hit', 'hits');
  if (g.isNewBest && g.previousBest !== null) return { win: true, title: 'New personal best!', sub: `${pts}, ${formatNumber(g.score.points - g.previousBest)} more than before.` };
  if (g.isNewBest) return { win: true, title: 'First personal best!', sub: `${pts} with ${hits}.` };
  if (g.rank !== null) return { win: false, title: `Place ${g.rank}`, sub: `${pts} on this device's leaderboard.` };
  if (g.score.points <= 0) return { win: false, title: 'No hits', sub: 'Aim for the targets on the conveyor belts.' };
  return { win: false, title: 'Game over!', sub: `${pts} with ${hits}.` };
}

export class GalleryView {
  private readonly el: HTMLElement;
  private readonly refs: Record<string, HTMLElement> = {};
  private readonly canvas: HTMLCanvasElement;
  private ctx!: CanvasRenderingContext2D;
  private readonly field: GalleryField;
  private readonly t0 = performance.now();
  private raf = 0;
  private destroyed = false;
  private readonly flights = new Map<Shot, Flight>();
  private readonly myTxIds = new Set<string>();
  private pullIndex = 0;
  private readonly holes = new Map<number, Hole[]>();
  /** Flip angle per target: 1 = standing, 0 = flipped over */
  private readonly flip = new Map<number, number>();
  private pops: Pop[] = [];
  private particles: Particle[] = [];
  private wallMarks: { x: number; y: number; born: number }[] = [];
  private readonly bulbs = new Float32Array(BULBS);
  private bulbFlash = 0;
  private blockSeq = 0;
  private pointer: { x: number; y: number; mouse: boolean; at: number } | null = null;
  private recoil = 0;
  private finaleState: { done: () => void; startedAt: number } | null = null;
  private readonly reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  private readonly cleanup: (() => void)[] = [];

  constructor(
    host: HTMLElement,
    private readonly round: SprintRound,
    private readonly chain: Chain,
    best: number | null,
    private readonly lanes: number,
    seed: number,
  ) {
    this.field = new GalleryField(seed);
    host.innerHTML = `
      <section class="round gallery" data-phase="countdown" aria-label="Shooting Gallery">
        <div class="scoreline">
          <div class="side me"><span class="label">Points</span><span class="num" data-r="points">0</span></div>
          <div class="clock"><span class="num" data-r="clock">–</span><span class="label" data-r="clockLabel">seconds</span></div>
          <div class="side ghost"><span class="label">Your best</span><span class="num" data-r="best">${best === null ? '–' : formatNumber(best)}</span></div>
        </div>
        <div class="g-stage">
          <canvas class="g-canvas" aria-label="Shooting Gallery: click the targets"></canvas>
          ${roundCountdown(round.stats(chain.daa, chain.daaPerSecond()).countdownSeconds)}
          <button class="fs-btn" type="button" data-r="fs" aria-label="Full screen" aria-pressed="false">
            <svg class="enter" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>
            <svg class="exit" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
          <div class="finale" data-r="finale" hidden><p class="finale-title" data-r="finaleTitle" aria-live="assertive"></p></div>
        </div>
        <p class="phase" data-r="phase" aria-live="polite"></p>
        <dl class="stats">
          <div><dt>Shots</dt><dd data-r="shots">0</dd></div>
          <div><dt>Hits</dt><dd data-r="hits">0</dd></div>
          <div><dt>In flight</dt><dd data-r="inflight">0</dd></div>
          <div><dt>To a block</dt><dd data-r="blocktime">–</dd></div>
        </dl>
        <p class="rotate-tip">Turn your phone sideways for a bigger range.</p>
        <p class="hint">Every click is a shot and a transaction. Center ${RING_POINTS[0]} points, outer ring ${RING_POINTS[RING_POINTS.length - 1]}, top row ×3. Points count once the shot is in a block. At most 10 shots per second, ${formatNumber(MAX_PULLS_PER_ROUND)} per round.</p>
      </section>`;
    this.el = host.querySelector('.gallery') as HTMLElement;
    for (const node of this.el.querySelectorAll<HTMLElement>('[data-r]')) this.refs[node.dataset.r as string] = node;
    this.canvas = this.el.querySelector('.g-canvas') as HTMLCanvasElement;
    this.resize();

    const onDown = (e: PointerEvent) => {
      e.preventDefault();
      const p = this.toField(e);
      this.pointer = { ...p, mouse: e.pointerType === 'mouse', at: performance.now() };
      if (this.finaleState) this.trySkip();
      else this.fire(p.x, p.y, e.timeStamp, e.pointerType !== 'mouse');
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      this.pointer = { ...this.toField(e), mouse: true, at: performance.now() };
    };
    const onLeave = () => {
      if (this.pointer?.mouse) this.pointer = null;
    };
    const finale = this.refs.finale as HTMLElement;
    const onFinaleTap = () => this.trySkip();
    // Full screen (ADR 0028): button at the top right of the field; the choice also applies to the next rounds
    const fsBtn = this.refs.fs as HTMLButtonElement;
    const onFs = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
      this.setFullscreen(!this.el.classList.contains('fs'), true);
    };
    const onFsChange = () => {
      // Leaving the browser's full screen (Esc, Back): also end the full-screen view
      if (!document.fullscreenElement && this.nativeFullscreen) {
        this.nativeFullscreen = false;
        this.setFullscreen(false, true);
      }
    };
    fsBtn.addEventListener('click', onFs);
    document.addEventListener('fullscreenchange', onFsChange);
    if (loadFullscreenPref()) this.setFullscreen(true, false);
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
      () => fsBtn.removeEventListener('click', onFs),
      () => document.removeEventListener('fullscreenchange', onFsChange),
      offBlock,
      () => ro.disconnect(),
    );
    this.raf = requestAnimationFrame((t) => this.frame(t));
    // Dev server: field reachable from outside for checking, like window.__blocktug
    if (import.meta.env.DEV) (window as unknown as { __blocktugGallery?: GalleryView }).__blocktugGallery = this;
  }

  /** Dev server and tests only: field and game time, for targeted shooting */
  get debug(): { field: GalleryField; time: number; canvas: HTMLCanvasElement } {
    return { field: this.field, time: this.time(), canvas: this.canvas };
  }

  /** Game time in seconds since the view opened. Targets and hits follow it. */
  private time(now = performance.now()): number {
    return (now - this.t0) / 1000;
  }

  private toField(e: PointerEvent): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    return { x: ((e.clientX - rect.left) / rect.width) * FIELD_W, y: ((e.clientY - rect.top) / rect.height) * FIELD_H };
  }

  private resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const cssW = this.canvas.clientWidth || this.canvas.parentElement?.clientWidth || 320;
    const cssH = (cssW * FIELD_H) / FIELD_W;
    this.canvas.width = Math.round(cssW * dpr);
    this.canvas.height = Math.round(cssH * dpr);
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas not available');
    const scale = (cssW * dpr) / FIELD_W;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    this.ctx = ctx;
  }

  private muzzle(): { x: number; y: number; angle: number } {
    const aim = this.pointer ?? { x: FIELD_W / 2, y: 200 };
    const angle = Math.atan2(aim.y - MUZZLE_PIVOT.y, aim.x - MUZZLE_PIVOT.x);
    const len = BARREL - this.recoil * 14;
    return { x: MUZZLE_PIVOT.x + Math.cos(angle) * len, y: MUZZLE_PIVOT.y + Math.sin(angle) * len, angle };
  }

  /** `at`: time of the click (event.timeStamp). What was visible is scored (aimSeen). */
  private fire(x: number, y: number, at = performance.now(), touch = false): void {
    if (this.round.phase !== 'running') {
      if (this.round.phase === 'countdown') this.pop(x, y, 'Not yet', '', '#ffffff');
      return;
    }
    const now = performance.now();
    const time = this.time(at > 0 && at <= now ? at : now);
    const lookback = touch ? AIM_LOOKBACK_S.touch : AIM_LOOKBACK_S.mouse;
    const aim = this.field.aimSeen(x, y, time, lookback);
    const shot = shotFrom(aim, x, y, time);
    const res = this.round.input(shot);
    if (res === 'full') {
      this.pop(x, y, 'Too fast', '', '#ffd9a0');
      return;
    }
    if (res === 'ignored') return;
    // Target already hit, waiting for the block: say why the shot does not count
    // Shot at a target that is already hit: explain only once per hit, then stay quiet (ADR 0028)
    const taken = aim ? null : this.field.takenAt(x, y, time, lookback);
    if (taken && !this.explained.has(taken.id)) {
      this.explained.add(taken.id);
      this.pops.push({ x, y: y - 8, text: '', sub: 'falls when confirmed', born: performance.now(), color: '#ffffff', quiet: true });
    }
    if (aim) {
      this.field.claim(aim.target.id, time);
      const list = this.holes.get(aim.target.id) ?? [];
      list.push({ dx: aim.dx, dy: aim.dy, shot });
      this.holes.set(aim.target.id, list);
    }
    const m = this.muzzle();
    this.flights.set(shot, { shot, rec: null, firedAt: performance.now(), from: { x: m.x, y: m.y }, state: 'flying', doneAt: null });
    this.recoil = 1;
  }

  private onBlock(b: BlockNotice): void {
    this.blockSeq++;
    if (this.reduceMotion) return;
    this.bulbs[this.blockSeq % BULBS] = 1;
    if (b.txIds.some((id) => this.myTxIds.has(id))) this.bulbFlash = 1;
  }

  /** Assign new transactions to the shots and evaluate confirmed or rejected ones. */
  private track(now: number): void {
    const pulls = this.round.pulls;
    for (; this.pullIndex < pulls.length; this.pullIndex++) {
      const rec = pulls[this.pullIndex];
      if (!rec?.shot) continue;
      const f = this.flights.get(rec.shot);
      if (f) f.rec = rec;
      this.myTxIds.add(rec.txId);
    }
    for (const f of this.flights.values()) {
      if (f.state !== 'flying' || !f.rec) continue;
      if (f.rec.error) {
        f.state = 'failed';
        f.doneAt = now;
        if (f.shot.target !== null) {
          this.field.release(f.shot.target);
          this.dropHole(f.shot);
        }
        const p = this.impactPoint(f.shot);
        this.pop(p.x, p.y, 'rejected', 'costs nothing', '#ffb0a8');
      } else if (f.rec.blockDaa !== undefined && f.rec.confirmedAt !== undefined) {
        f.doneAt = now;
        const blockMs = f.rec.confirmedAt - f.rec.sentAt;
        const p = this.impactPoint(f.shot);
        if (f.shot.target !== null) {
          f.state = 'hit';
          this.field.knock(f.shot.target, this.time(now));
          this.pop(p.x, p.y - 10, `+${f.shot.points}`, formatMs(blockMs), f.shot.ring === 0 ? COLORS.gold : '#ffffff');
          this.burst(p.x, p.y, f.shot.ring === 0 ? 18 : 10, f.shot.ring === 0 ? COLORS.gold : COLORS.cream);
        } else {
          f.state = 'miss';
          this.wallMarks.push({ x: f.shot.x, y: f.shot.y, born: now });
          this.burst(f.shot.x, f.shot.y, 6, '#c9a27a');
          this.pops.push({ x: f.shot.x, y: f.shot.y - 8, text: '', sub: formatMs(blockMs), born: now, color: '#ffffff', quiet: true });
        }
      }
    }
    for (const [shot, f] of this.flights) if (f.doneAt !== null && now - f.doneAt > 1200) this.flights.delete(shot);
  }

  private dropHole(shot: Shot): void {
    if (shot.target === null) return;
    const list = this.holes.get(shot.target);
    if (!list) return;
    const rest = list.filter((h) => h.shot !== shot);
    if (rest.length) this.holes.set(shot.target, rest);
    else this.holes.delete(shot.target);
  }

  /** Where the cork lands: on the target (which keeps moving) or on the wall. */
  private impactPoint(shot: Shot, time = this.time()): { x: number; y: number } {
    if (shot.target === null) return { x: shot.x, y: shot.y };
    const target = this.field.targets[shot.target];
    if (!target) return { x: shot.x, y: shot.y };
    const c = this.field.position(target, time);
    return { x: c.x + shot.x, y: c.y + shot.y };
  }

  private pop(x: number, y: number, text: string, sub: string, color: string): void {
    this.pops.push({ x, y, text, sub, born: performance.now(), color });
  }

  private burst(x: number, y: number, n: number, color: string): void {
    if (this.reduceMotion) return;
    const now = performance.now();
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = 60 + Math.random() * 140;
      this.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 40, born: now, life: 0.45 + Math.random() * 0.3, color, size: 1.5 + Math.random() * 2.5 });
    }
  }

  finale(result: LastResult): Promise<void> {
    if (this.destroyed) return Promise.resolve();
    const { win, title, sub } = describeGalleryFinale(result);
    const overlay = this.refs.finale as HTMLElement;
    overlay.dataset.outcome = win ? 'win' : 'none';
    overlay.hidden = false;
    this.text('finaleTitle', title);
    this.text('phase', sub);
    if (result.gallery) this.text('points', formatNumber(result.gallery.score.points));
    this.el.dataset.phase = 'finale';
    if (win) {
      for (let i = 0; i < 6; i++) this.burst(120 + i * 96, 140 + (i % 2) * 40, 16, i % 2 ? COLORS.gold : COLORS.accent);
      this.bulbFlash = 1;
    }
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
    // Show the result normally again; the choice stays stored for the next round
    delete document.body.dataset.fullscreen;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined);
  }

  private nativeFullscreen = false;
  /** Targets for which "falls when confirmed" has already been shown for the current hit */
  private readonly explained = new Set<number>();

  /**
   * Full-screen view: header, footer and everything except the game disappear (works everywhere, iPhone too).
   * Optionally also the browser's full screen (Android, computers, iPad; Safari on the iPhone cannot do this).
   */
  private setFullscreen(on: boolean, byUser: boolean): void {
    this.el.classList.toggle('fs', on);
    if (on) document.body.dataset.fullscreen = '1';
    else delete document.body.dataset.fullscreen;
    const btn = this.refs.fs as HTMLButtonElement;
    btn.setAttribute('aria-pressed', String(on));
    btn.setAttribute('aria-label', on ? 'Exit full screen' : 'Full screen');
    if (byUser) saveFullscreenPref(on);
    if (on && byUser) requestNativeFullscreen().then((ok) => (this.nativeFullscreen = ok));
    if (!on && document.fullscreenElement) document.exitFullscreen().catch(() => undefined);
    window.scrollTo({ top: 0 });
  }

  private text(ref: string, value: string): void {
    const node = this.refs[ref];
    if (node && node.textContent !== value) node.textContent = value;
  }

  private lastFrame = performance.now();

  private frame(now: number): void {
    if (this.destroyed) return;
    const dt = Math.min(0.05, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    const clock = performance.now();
    this.track(clock);
    this.field.refresh(this.time(clock));
    for (const t of this.field.targets) {
      if (this.field.open(t) && this.holes.has(t.id)) this.holes.delete(t.id);
      // Target is free again: on the next hit the note may appear again
      if (t.claimedAt === null) this.explained.delete(t.id);
    }
    this.recoil = Math.max(0, this.recoil - dt * 6);
    for (let i = 0; i < BULBS; i++) this.bulbs[i] = Math.max(0, (this.bulbs[i] ?? 0) - dt * 2.2);
    this.bulbFlash = Math.max(0, this.bulbFlash - dt * 2.5);
    if (!this.finaleState) this.updateText();
    this.draw(clock, dt);
    const running = this.round.phase !== 'done' || this.finaleState !== null || [...this.flights.values()].some((f) => f.state === 'flying');
    this.raf = running ? requestAnimationFrame((n) => this.frame(n)) : 0;
  }

  private updateText(): void {
    const s = this.round.stats(this.chain.daa, this.chain.daaPerSecond());
    // like scoring: only hits that are in a block within the round including the grace period
    const w = this.round.window;
    let points = 0;
    let hits = 0;
    for (const p of this.round.pulls) {
      if (!p.shot || p.shot.points <= 0 || p.error || p.blockDaa === undefined || p.blockDaa < w.start || p.blockDaa >= w.graceEnd) continue;
      points += p.shot.points;
      hits++;
    }
    this.text('points', formatNumber(points));
    this.text('shots', formatNumber(s.sent));
    this.text('hits', formatNumber(hits));
    this.text('inflight', formatNumber(s.inflight + this.round.waitingShots.length));
    this.text('blocktime', s.medianBlockTime == null ? '–' : formatMs(s.medianBlockTime));
    if (s.phase === 'countdown') {
      this.text('countdown', countdownNumber(s.countdownSeconds));
      this.el.dataset.phase = 'countdown';
    } else if (s.phase === 'running') {
      this.text('clock', String(Math.ceil(s.secondsLeft)));
      this.text('clockLabel', 'seconds');
      this.text('phase', s.capReached ? `${formatNumber(MAX_PULLS_PER_ROUND)} shots fired. That is all for this round.` : 'Fire!');
      this.el.dataset.phase = 'running';
    } else {
      this.text('clock', '0');
      this.text('clockLabel', "time's up");
      this.text('phase', "Time's up! Your last shots are landing in blocks …");
      this.el.dataset.phase = 'grace';
    }
  }

  // ---------- Drawing (field units 720 × 480) ----------

  private draw(now: number, dt: number): void {
    const ctx = this.ctx;
    const time = this.time(now);
    this.drawWall(ctx);
    for (let r = 0; r < ROWS.length; r++) this.drawRail(ctx, r);
    this.drawWallMarks(ctx, now);
    for (const t of this.field.targets) this.drawTarget(ctx, t, time, dt);
    this.drawAwning(ctx);
    this.drawCounter(ctx);
    this.drawFlights(ctx, now, time);
    this.drawGun(ctx);
    this.drawParticles(ctx, now, dt);
    this.drawPops(ctx, now);
    this.drawCrosshair(ctx, now);
  }

  private drawWall(ctx: CanvasRenderingContext2D): void {
    const g = ctx.createLinearGradient(0, AWNING_H, 0, COUNTER_Y);
    g.addColorStop(0, COLORS.wallTop);
    g.addColorStop(1, COLORS.wallBottom);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, FIELD_W, FIELD_H);
    // folds in the curtain
    for (let x = 0; x < FIELD_W; x += 40) {
      const fold = ctx.createLinearGradient(x, 0, x + 40, 0);
      fold.addColorStop(0, 'rgba(255,255,255,0)');
      fold.addColorStop(0.5, 'rgba(255,255,255,0.045)');
      fold.addColorStop(1, 'rgba(0,0,0,0.08)');
      ctx.fillStyle = fold;
      ctx.fillRect(x, AWNING_H, 40, COUNTER_Y - AWNING_H);
    }
    // light cones from above
    const spot = ctx.createRadialGradient(FIELD_W / 2, AWNING_H, 20, FIELD_W / 2, AWNING_H + 120, 420);
    spot.addColorStop(0, 'rgba(255,214,150,0.22)');
    spot.addColorStop(1, 'rgba(255,214,150,0)');
    ctx.fillStyle = spot;
    ctx.fillRect(0, AWNING_H, FIELD_W, COUNTER_Y - AWNING_H);
  }

  private drawRail(ctx: CanvasRenderingContext2D, r: number): void {
    const row = ROWS[r];
    if (!row) return;
    const y = row.y + row.r + 16;
    const g = ctx.createLinearGradient(0, y - 3, 0, y + 4);
    g.addColorStop(0, COLORS.brass);
    g.addColorStop(1, COLORS.brassDark);
    ctx.fillStyle = g;
    ctx.fillRect(0, y - 3, FIELD_W, 7);
    // multiplier sign at the left edge
    ctx.fillStyle = COLORS.cream;
    roundRect(ctx, 8, y - 14, 34, 22, 6);
    ctx.fill();
    ctx.fillStyle = COLORS.redDark;
    ctx.font = '800 15px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`×${row.mult}`, 25, y - 2);
  }

  private drawTarget(ctx: CanvasRenderingContext2D, t: Target, time: number, dt: number): void {
    const row = this.field.spec(t);
    const c = this.field.position(t, time);
    const up = t.downAt === null;
    // Flipping: fall backwards, bounce briefly when standing up
    let k = this.flip.get(t.id) ?? 1;
    k = up ? Math.min(1, k + dt / 0.16) : Math.max(0, k - dt / 0.18);
    this.flip.set(t.id, k);
    const railY = row.y + row.r + 16;
    // post
    ctx.fillStyle = COLORS.woodDark;
    ctx.fillRect(c.x - 3, c.y + row.r * k - 2, 6, railY - (c.y + row.r * k) + 2);
    if (k <= 0.02) {
      ctx.fillStyle = COLORS.redDark;
      ctx.fillRect(c.x - row.r, c.y + row.r - 3, row.r * 2, 5);
      return;
    }
    ctx.save();
    ctx.translate(c.x, c.y + row.r);
    ctx.scale(1, k);
    ctx.translate(0, -row.r);
    // shadow
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.arc(3, 4, row.r, 0, Math.PI * 2);
    ctx.fill();
    // rings from the outside in
    const n = RING_POINTS.length;
    for (let i = n - 1; i >= 0; i--) {
      ctx.fillStyle = i === 0 ? COLORS.gold : i % 2 === 1 ? COLORS.cream : COLORS.red;
      ctx.beginPath();
      ctx.arc(0, 0, (row.r * (i + 1)) / n, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = COLORS.ink;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, row.r, 0, Math.PI * 2);
    ctx.stroke();
    // Hit, waiting for the block: paler, with a pulsing rim. Further shots only count after it stands up again.
    if (up && t.claimedAt !== null) {
      const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 110);
      ctx.fillStyle = 'rgba(33,7,14,0.38)';
      ctx.beginPath();
      ctx.arc(0, 0, row.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = `rgba(255,217,160,${0.45 + pulse * 0.45})`;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, row.r + 3 + pulse * 2, 0, Math.PI * 2);
      ctx.stroke();
    }
    // shine
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, row.r - 3, Math.PI * 1.1, Math.PI * 1.45);
    ctx.stroke();
    // Bullet marks: waiting ones pulse until the block arrives
    const holes = this.holes.get(t.id);
    if (holes) {
      for (const h of holes) {
        const f = this.flights.get(h.shot);
        const waiting = !f || f.state === 'flying';
        const arrived = f ? 1 - Math.exp(-(performance.now() - f.firedAt) / 1000 / FLIGHT_TAU) : 1;
        if (waiting && arrived < 0.9) continue; // the cork is still on its way
        ctx.fillStyle = COLORS.ink;
        ctx.beginPath();
        ctx.arc(h.dx, h.dy, 3.2, 0, Math.PI * 2);
        ctx.fill();
        if (waiting) {
          const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 90);
          ctx.strokeStyle = `rgba(255,255,255,${0.35 + pulse * 0.5})`;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(h.dx, h.dy, 6 + pulse * 3, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
    }
    ctx.restore();
  }

  private drawWallMarks(ctx: CanvasRenderingContext2D, now: number): void {
    this.wallMarks = this.wallMarks.filter((m) => now - m.born < 3000);
    for (const m of this.wallMarks) {
      const a = 1 - (now - m.born) / 3000;
      ctx.fillStyle = `rgba(10,2,4,${0.7 * a})`;
      ctx.beginPath();
      ctx.arc(m.x, m.y, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawAwning(ctx: CanvasRenderingContext2D): void {
    const stripe = 48;
    for (let i = 0; i * stripe < FIELD_W; i++) {
      const x = i * stripe;
      ctx.fillStyle = i % 2 ? COLORS.cream : COLORS.red;
      ctx.fillRect(x, 0, stripe, AWNING_H - 12);
      ctx.beginPath();
      ctx.arc(x + stripe / 2, AWNING_H - 12, stripe / 2, 0, Math.PI);
      ctx.fill();
    }
    const shade = ctx.createLinearGradient(0, 0, 0, AWNING_H + 12);
    shade.addColorStop(0, 'rgba(0,0,0,0.25)');
    shade.addColorStop(0.6, 'rgba(0,0,0,0)');
    shade.addColorStop(1, 'rgba(0,0,0,0.18)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, FIELD_W, AWNING_H + 12);
    // sign, as wide as the lettering
    const sign = 'SHOOTING GALLERY';
    ctx.font = '900 20px system-ui, sans-serif';
    const w = Math.ceil(ctx.measureText(sign).width) + 40;
    ctx.fillStyle = COLORS.woodDark;
    roundRect(ctx, FIELD_W / 2 - w / 2 - 3, 7, w + 6, 38, 9);
    ctx.fill();
    ctx.fillStyle = COLORS.cream;
    roundRect(ctx, FIELD_W / 2 - w / 2, 10, w, 32, 7);
    ctx.fill();
    ctx.fillStyle = COLORS.redDark;
    ctx.font = '900 20px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(sign, FIELD_W / 2, 27);
    // chaser lights: each bulb lights up on a new block
    const step = (FIELD_W - 40) / (BULBS - 1);
    for (let i = 0; i < BULBS; i++) {
      const x = 20 + i * step;
      const b = Math.max(0.22, this.bulbs[i] ?? 0, this.bulbFlash);
      const glow = ctx.createRadialGradient(x, BULB_Y, 1, x, BULB_Y, 18);
      glow.addColorStop(0, `rgba(255,214,122,${0.55 * b})`);
      glow.addColorStop(1, 'rgba(255,214,122,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(x - 18, BULB_Y - 18, 36, 36);
      ctx.fillStyle = b > 0.3 ? COLORS.bulb : '#8a6a3a';
      ctx.beginPath();
      ctx.arc(x, BULB_Y, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawCounter(ctx: CanvasRenderingContext2D): void {
    ctx.fillStyle = COLORS.woodLight;
    ctx.fillRect(0, COUNTER_Y, FIELD_W, 12);
    const front = ctx.createLinearGradient(0, COUNTER_Y + 12, 0, FIELD_H);
    front.addColorStop(0, COLORS.wood);
    front.addColorStop(1, COLORS.woodDark);
    ctx.fillStyle = front;
    ctx.fillRect(0, COUNTER_Y + 12, FIELD_W, FIELD_H - COUNTER_Y - 12);
    ctx.strokeStyle = 'rgba(0,0,0,0.25)';
    ctx.lineWidth = 1;
    for (let y = COUNTER_Y + 30; y < FIELD_H; y += 18) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(FIELD_W, y);
      ctx.stroke();
    }
    // Magazine: corks on the counter. Every confirmation gives one back.
    const s = this.round.stats(this.chain.daa, this.chain.daaPerSecond());
    const capacity = Math.max(1, this.lanes * CHAIN_DEPTH);
    const used = Math.min(capacity, s.inflight + this.round.waitingShots.length);
    const gap = 9;
    const x0 = 22;
    for (let i = 0; i < capacity; i++) {
      const x = x0 + i * gap;
      if (x > FIELD_W / 2 - 80) break;
      const here = i < capacity - used;
      ctx.globalAlpha = here ? 1 : 0.22;
      ctx.fillStyle = COLORS.corkDark;
      ctx.fillRect(x - 3, COUNTER_Y - 8, 6, 9);
      ctx.fillStyle = COLORS.cork;
      ctx.beginPath();
      ctx.ellipse(x, COUNTER_Y - 8, 3, 1.6, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = 'rgba(246,234,210,0.8)';
    ctx.font = '700 12px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    // "Corks" was not understood; now the free shots live (glossary: magazine, UI "shots ready")
    ctx.fillText(`Shots ready: ${capacity - used} · back when Kaspa confirms`, x0 - 4, COUNTER_Y + 30);
  }

  private drawFlights(ctx: CanvasRenderingContext2D, now: number, time: number): void {
    for (const f of this.flights.values()) {
      if (f.state !== 'flying' && f.state !== 'failed') continue;
      const to = this.impactPoint(f.shot, time);
      const age = (now - f.firedAt) / 1000;
      let p = 1 - Math.exp(-age / FLIGHT_TAU);
      let x = f.from.x + (to.x - f.from.x) * p;
      let y = f.from.y + (to.y - f.from.y) * p;
      let alpha = 1;
      if (f.state === 'failed' && f.doneAt !== null) {
        const fall = (now - f.doneAt) / 1000;
        y += 300 * fall * fall;
        alpha = Math.max(0, 1 - fall * 1.5);
        p = Math.min(p, 0.95);
      } else if (p > 0.9) {
        // at the target: a slight tremble until the block arrives
        x += Math.sin(now / 40) * 0.8;
        y += Math.cos(now / 50) * 0.8;
      }
      const size = 8 - p * 4.5;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = COLORS.corkDark;
      ctx.beginPath();
      ctx.ellipse(x, y, size, size * 0.8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = COLORS.cork;
      ctx.beginPath();
      ctx.ellipse(x - size * 0.15, y - size * 0.15, size * 0.75, size * 0.6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  private drawGun(ctx: CanvasRenderingContext2D): void {
    const m = this.muzzle();
    ctx.save();
    ctx.translate(MUZZLE_PIVOT.x, MUZZLE_PIVOT.y);
    ctx.rotate(m.angle);
    const back = -this.recoil * 14;
    // stock
    ctx.fillStyle = COLORS.woodLight;
    ctx.beginPath();
    ctx.moveTo(back - 40, -16);
    ctx.lineTo(back + 40, -9);
    ctx.lineTo(back + 40, 9);
    ctx.lineTo(back - 40, 16);
    ctx.closePath();
    ctx.fill();
    // barrel
    const g = ctx.createLinearGradient(0, -7, 0, 7);
    g.addColorStop(0, '#d6dde0');
    g.addColorStop(0.5, '#8d979c');
    g.addColorStop(1, '#4b5357');
    ctx.fillStyle = g;
    roundRect(ctx, back + 30, -6.5, BARREL - 30, 13, 4);
    ctx.fill();
    ctx.fillStyle = COLORS.brass;
    ctx.fillRect(back + BARREL - 10, -8, 10, 16);
    ctx.restore();
    if (this.recoil > 0.6 && !this.reduceMotion) {
      ctx.fillStyle = `rgba(255,240,200,${(this.recoil - 0.6) * 1.6})`;
      ctx.beginPath();
      ctx.arc(m.x, m.y, 10, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawParticles(ctx: CanvasRenderingContext2D, now: number, dt: number): void {
    this.particles = this.particles.filter((p) => (now - p.born) / 1000 < p.life);
    for (const p of this.particles) {
      p.vy += 420 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const a = 1 - (now - p.born) / 1000 / p.life;
      ctx.globalAlpha = a;
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    ctx.globalAlpha = 1;
  }

  private drawPops(ctx: CanvasRenderingContext2D, now: number): void {
    this.pops = this.pops.filter((p) => now - p.born < 1100);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const p of this.pops) {
      const age = (now - p.born) / 1100;
      const y = p.y - 34 * age;
      ctx.globalAlpha = age < 0.7 ? 1 : 1 - (age - 0.7) / 0.3;
      if (p.text) {
        ctx.font = '900 24px system-ui, sans-serif';
        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(26,10,14,0.85)';
        ctx.strokeText(p.text, p.x, y);
        ctx.fillStyle = p.color;
        ctx.fillText(p.text, p.x, y);
      }
      if (p.sub) {
        ctx.font = p.quiet ? '600 11px system-ui, sans-serif' : '700 13px system-ui, sans-serif';
        if (!p.quiet) {
          ctx.lineWidth = 3;
          ctx.strokeStyle = 'rgba(26,10,14,0.85)';
          ctx.strokeText(p.sub, p.x, y + (p.text ? 19 : 0));
        }
        ctx.fillStyle = p.quiet ? 'rgba(246,234,210,0.45)' : COLORS.accent;
        ctx.fillText(p.sub, p.x, y + (p.text ? 19 : 0));
      }
    }
    ctx.globalAlpha = 1;
  }

  private drawCrosshair(ctx: CanvasRenderingContext2D, now: number): void {
    const p = this.pointer;
    if (!p) return;
    if (!p.mouse && now - p.at > 350) return;
    ctx.strokeStyle = 'rgba(26,10,14,0.8)';
    ctx.lineWidth = 4;
    this.crossPath(ctx, p.x, p.y);
    ctx.stroke();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.8;
    this.crossPath(ctx, p.x, p.y);
    ctx.stroke();
  }

  private crossPath(ctx: CanvasRenderingContext2D, x: number, y: number): void {
    ctx.beginPath();
    ctx.arc(x, y, 13, 0, Math.PI * 2);
    for (const [ax, ay] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      ctx.moveTo(x + ax * 6, y + ay * 6);
      ctx.lineTo(x + ax * 19, y + ay * 19);
    }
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

// ---------- Full screen (ADR 0028) ----------

const FULLSCREEN_KEY = 'blocktug-gallery-fullscreen';

export function loadFullscreenPref(): boolean {
  try {
    return localStorage.getItem(FULLSCREEN_KEY) === '1';
  } catch {
    return false;
  }
}

function saveFullscreenPref(on: boolean): void {
  try {
    if (on) localStorage.setItem(FULLSCREEN_KEY, '1');
    else localStorage.removeItem(FULLSCREEN_KEY);
  } catch {
    // never mind: then only for this round
  }
}

/** The browser's full screen, only allowed from a click. Also rotates Android phones to landscape. */
export async function requestNativeFullscreen(): Promise<boolean> {
  const root = document.documentElement;
  if (document.fullscreenElement) return true;
  if (typeof root.requestFullscreen !== 'function') return false;
  try {
    await root.requestFullscreen({ navigationUI: 'hide' });
    const orientation = screen.orientation as unknown as { lock?: (o: string) => Promise<void> } | undefined;
    await orientation?.lock?.('landscape').catch(() => undefined);
    return true;
  } catch {
    return false;
  }
}
