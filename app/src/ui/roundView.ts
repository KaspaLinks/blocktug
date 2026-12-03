// Game view of a round: rope (smoothed, because pulls arrive batched in blocks),
// block band (every block on the network, highlighted when it holds own pulls) and the pull button.
// The rope shows a 3D scene with figures (ADR 0017). Without WebGL or with "reduce motion" it stays a 2D rope.
import { MAX_PULLS_PER_ROUND } from '../config';
import { count, formatMs, formatNumber } from '../lib/format';
import type { Chain } from '../chain/chainWatcher';
import { ropeTarget } from '../game/scoring';
import type { LastResult } from '../game/game';
import type { RoundStats, SprintRound } from '../game/sprintRound';
import { countdownNumber, roundCountdown } from './roundIntro';
import type { Outcome, TugScene } from './tugScene';

const ROPE_HEIGHT = 132;
const BAND_HEIGHT = 64;
const BLOCK_PITCH = 9;
const BLOCK_SIZE = 7;

interface Palette {
  bg: string;
  rope: string;
  ropeDark: string;
  accent: string;
  ghost: string;
  line: string;
  mute: string;
  surface: string;
}

function readPalette(): Palette {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  return {
    bg: v('--bg', '#0b1215'),
    rope: v('--rope', '#d6a45e'),
    ropeDark: v('--rope-dark', '#8f6a35'),
    accent: v('--accent', '#49eacb'),
    ghost: v('--ghost', '#6f8790'),
    line: v('--line', '#22323a'),
    mute: v('--mute', '#93a6ad'),
    surface: v('--surface', '#121c20'),
  };
}

function setupCanvas(canvas: HTMLCanvasElement, height: number): { ctx: CanvasRenderingContext2D; width: number } {
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const width = canvas.clientWidth || canvas.parentElement?.clientWidth || 320;
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  canvas.style.height = `${height}px`;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas not available');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, width };
}

/** Only after this can the finale be skipped: whoever is still hammering "Pull" at the end of the round should not miss it. */
const SKIP_AFTER_MS = 1000;

/** Heading and subtitle of the finale. The other side is the personal best from the start of the round. */
export function describeFinale(r: LastResult, ghost: number): { outcome: Outcome; title: string; sub: string } {
  const mine = r.score.counted;
  const n = formatNumber;
  const pulls = (v: number) => count(v, 'pull', 'pulls');
  if (r.interrupted) {
    return { outcome: 'none', title: 'Round interrupted', sub: 'The connection dropped. The result does not count as a personal best.' };
  }
  if (mine > ghost) {
    return {
      outcome: 'win',
      title: 'You won!',
      sub: r.previousBest.own ? `New personal best: ${pulls(mine)}, ${n(mine - ghost)} more than before.` : `Starting value beaten: ${pulls(mine)}.`,
    };
  }
  if (mine === ghost) return { outcome: 'draw', title: 'Draw', sub: `${n(mine)} to ${pulls(ghost)}.` };
  return {
    outcome: 'lose',
    title: ghost - mine <= 10 ? 'So close' : r.previousBest.own ? 'Your best still stands' : 'Starting value not reached',
    sub: r.previousBest.own
      ? `${n(mine)} to ${pulls(ghost)}. You were ${n(ghost - mine)} short.`
      : `${n(mine)} to ${pulls(ghost)}. Still, this is your first personal best.`,
  };
}

type SceneModule = typeof import('./tugScene');
let sceneModule: Promise<SceneModule | null> | null = null;

/** Preloads the 3D scene (three.js, separate chunk), e.g. as soon as the lanes are ready. */
/** Why the 2D rope is shown instead of the 3D scene; shown in small print below the rope (ADR 0031) */
let sceneFallbackReason = 'the 3D scene is not available.';

export function preloadScene(): Promise<SceneModule | null> {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    sceneFallbackReason = '“Reduce motion” is on in your device settings.';
    return Promise.resolve(null);
  }
  sceneModule ??= import('./tugScene').catch((err: unknown) => {
    sceneFallbackReason = 'the 3D scene could not be loaded.';
    console.warn('[kasgames] 3D scene not loaded, staying with 2D', err);
    sceneModule = null;
    return null;
  });
  return sceneModule;
}

export class RoundView {
  private readonly el: HTMLElement;
  private readonly refs: Record<string, HTMLElement> = {};
  private rope!: { ctx: CanvasRenderingContext2D; width: number };
  private band!: { ctx: CanvasRenderingContext2D; width: number };
  private readonly palette = readPalette();
  private raf = 0;
  private lastFrame = performance.now();
  private ropeX = 0;
  private ropeV = 0;
  private bandScroll = 0;
  private lastSeq = -1;
  private scene: TugScene | null = null;
  /** Frame times during the round, to detect slow devices (ADR 0029) */
  private frameTimes: number[] = [];
  private resolutionChecked = false;
  private destroyed = false;
  /** last block evaluated for the figures' jerk */
  private yankSeq = -1;
  private lastGhost = 0;
  private finaleState: { done: () => void; startedAt: number } | null = null;
  private readonly reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  private readonly cleanup: (() => void)[] = [];

  constructor(
    host: HTMLElement,
    private readonly round: SprintRound,
    private readonly chain: Chain,
    private readonly ghostBest: number,
    laneCount: number,
    /** true while this name has no personal best of its own yet and the starting value pulls */
    ghostIsStart = false,
  ) {
    host.innerHTML = `
      <section class="round" data-phase="countdown" aria-label="Tug of War round">
        <div class="scoreline">
          <div class="side me"><span class="label">You</span><span class="num" data-r="mine">0</span><span class="pending" data-r="pending"></span></div>
          <div class="clock"><span class="num" data-r="clock">–</span><span class="label" data-r="clockLabel">seconds</span></div>
          <div class="side ghost"><span class="label">${ghostIsStart ? 'Starting value' : 'Your best'}</span><span class="num" data-r="ghost">0</span>${ghostIsStart ? `<span class="pending">to beat · ${formatNumber(ghostBest / 30)} per second</span>` : ''}</div>
        </div>
        <div class="rope-wrap">
          <canvas class="rope-canvas" aria-hidden="true"></canvas><canvas class="scene-canvas" aria-hidden="true" hidden></canvas>
          ${roundCountdown(round.stats(chain.daa, chain.daaPerSecond()).countdownSeconds)}
          <div class="finale" data-r="finale" hidden><p class="finale-title" data-r="finaleTitle" aria-live="assertive"></p></div>
        </div>
        <p class="scene-note" data-r="sceneNote"></p>
        <p class="phase" data-r="phase" aria-live="polite"></p>
        <button class="pull" type="button" data-r="pull">Pull</button>
        <p class="hint">Space bar works too · at most 10 pulls per second · ${formatNumber(MAX_PULLS_PER_ROUND)} count at most</p>
        <div class="band-wrap">
          <canvas class="band-canvas" aria-hidden="true"></canvas>
          <p class="band-label"><span>Blocks on the network, <b>bright</b> with your pulls</span><span><span data-r="bps">–</span> blocks/s</span></p>
        </div>
        <dl class="stats">
          <div><dt>Sent</dt><dd data-r="sent">0</dd></div>
          <div><dt>In flight</dt><dd data-r="inflight">0</dd></div>
          <div><dt>Block time</dt><dd data-r="blocktime">–</dd></div>
          <div><dt>Lanes</dt><dd data-r="lanes">${laneCount}</dd></div>
        </dl>
      </section>`;
    this.el = host.querySelector('.round') as HTMLElement;
    for (const node of this.el.querySelectorAll<HTMLElement>('[data-r]')) this.refs[node.dataset.r as string] = node;
    this.resize();

    const pull = this.refs.pull as HTMLButtonElement;
    const onPointer = (e: PointerEvent) => {
      e.preventDefault();
      this.hit();
    };
    pull.addEventListener('pointerdown', onPointer);
    pull.addEventListener('contextmenu', (e) => e.preventDefault());
    const finale = this.refs.finale as HTMLElement;
    const onFinaleTap = () => this.trySkip();
    finale.addEventListener('pointerdown', onFinaleTap);
    this.cleanup.push(() => finale.removeEventListener('pointerdown', onFinaleTap));
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Space' && e.code !== 'Enter') return;
      e.preventDefault();
      if (!e.repeat) this.hit(); // holding the key down does not count as an auto-clicker
    };
    window.addEventListener('keydown', onKey);
    const ro = new ResizeObserver(() => this.resize());
    ro.observe(this.el);
    this.cleanup.push(
      () => pull.removeEventListener('pointerdown', onPointer),
      () => window.removeEventListener('keydown', onKey),
      () => ro.disconnect(),
    );
    this.raf = requestAnimationFrame((t) => this.frame(t));
    void preloadScene().then((mod) => this.attachScene(mod));
  }

  private attachScene(mod: SceneModule | null): void {
    const ropeCanvas = this.el.querySelector<HTMLCanvasElement>('.rope-canvas');
    const sceneCanvas = this.el.querySelector<HTMLCanvasElement>('.scene-canvas');
    if (!mod || this.destroyed || !ropeCanvas || !sceneCanvas) {
      if (!this.destroyed) this.text('sceneNote', `Simple view: ${sceneFallbackReason}`);
      return;
    }
    sceneCanvas.hidden = false;
    ropeCanvas.hidden = true;
    try {
      const scene = new mod.TugScene(sceneCanvas, this.palette);
      scene.onLost = () => this.detachScene();
      this.scene = scene;
    } catch (err) {
      console.warn('[kasgames] WebGL not available, staying with 2D', err);
      this.detachScene('3D graphics are not available in this browser.');
    }
  }

  /** Back to the 2D rope, e.g. when the browser revokes the WebGL context. */
  private detachScene(reason = 'the browser reset the 3D graphics.'): void {
    this.text('sceneNote', `Simple view: ${reason}`);
    this.scene?.destroy();
    this.scene = null;
    const ropeCanvas = this.el.querySelector<HTMLCanvasElement>('.rope-canvas');
    const sceneCanvas = this.el.querySelector<HTMLCanvasElement>('.scene-canvas');
    if (sceneCanvas) sceneCanvas.hidden = true;
    if (ropeCanvas) ropeCanvas.hidden = false;
    this.resize();
  }

  private resize(): void {
    const ropeCanvas = this.el.querySelector<HTMLCanvasElement>('.rope-canvas');
    const bandCanvas = this.el.querySelector<HTMLCanvasElement>('.band-canvas');
    if (!ropeCanvas || !bandCanvas) return;
    if (!ropeCanvas.hidden) this.rope = setupCanvas(ropeCanvas, ROPE_HEIGHT);
    this.band = setupCanvas(bandCanvas, BAND_HEIGHT);
    this.scene?.resize();
  }

  /**
   * Finale after the round: winners cheer, losers topple over (3D), or just the heading (2D).
   * Resolves when it is over, skipped, or the view disappears.
   */
  finale(result: LastResult): Promise<void> {
    if (this.destroyed) return Promise.resolve();
    const { outcome, title, sub } = describeFinale(result, this.ghostBest);
    const overlay = this.refs.finale as HTMLElement;
    overlay.dataset.outcome = outcome;
    overlay.hidden = false;
    this.text('finaleTitle', title);
    this.text('phase', sub);
    this.shownMine = result.score.counted;
    this.text('mine', formatNumber(result.score.counted));
    this.text('pending', '');
    this.text('ghost', formatNumber(this.ghostBest));
    this.el.dataset.phase = 'finale';
    this.scene?.finish(outcome);
    if (this.raf === 0) {
      this.lastFrame = performance.now();
      this.raf = requestAnimationFrame((n) => this.frame(n));
    }
    const duration = !this.scene ? 2200 : outcome === 'win' ? 4300 : outcome === 'lose' ? 3500 : 2400;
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
        setTimeout(done, duration),
        setTimeout(() => {
          if (!this.finaleState) return;
          this.text('pull', 'See result');
          this.el.dataset.skippable = '';
        }, SKIP_AFTER_MS),
      );
    });
  }

  private trySkip(): void {
    const f = this.finaleState;
    if (f && performance.now() - f.startedAt >= SKIP_AFTER_MS) f.done();
  }

  private hit(): void {
    if (this.finaleState) {
      this.trySkip();
      return;
    }
    const res = this.round.input();
    const pull = this.refs.pull;
    if (!pull) return;
    pull.classList.remove('hit', 'over');
    void pull.offsetWidth; // restart the animation
    if (res === 'sent' || res === 'queued') pull.classList.add('hit');
    else if (res === 'full') pull.classList.add('over');
  }

  destroy(): void {
    this.destroyed = true;
    this.finaleState?.done();
    cancelAnimationFrame(this.raf);
    for (const fn of this.cleanup) fn();
    this.scene?.destroy();
    this.scene = null;
  }

  private text(ref: string, value: string): void {
    const node = this.refs[ref];
    if (node && node.textContent !== value) node.textContent = value;
  }

  private frame(t: number): void {
    const dt = Math.min(0.05, (t - this.lastFrame) / 1000);
    this.lastFrame = t;
    if (this.finaleState) {
      // Finale: the scene plays out by itself, the numbers are fixed.
      if (this.scene) this.scene.frame(dt, this.ropeX);
      else this.drawRope();
      this.drawBand(dt);
      this.raf = requestAnimationFrame((n) => this.frame(n));
      return;
    }
    const s = this.round.stats(this.chain.daa, this.chain.daaPerSecond());
    const ghost = Math.floor(this.ghostBest * s.progress);
    this.updateText(s, ghost, dt);
    this.stepRope(dt, ropeTarget(s.counted, ghost));
    if (this.scene) {
      this.yankFigures(ghost);
      this.scene.frame(dt, this.ropeX);
      this.checkFrameRate(dt, s.phase);
    } else {
      this.drawRope();
    }
    this.drawBand(dt);
    this.raf = s.phase !== 'done' ? requestAnimationFrame((n) => this.frame(n)) : 0;
  }

  /** After 45 frames of the round: if the mean frame time is above 28 ms (below ~35 frames/s), draw with fewer pixels. */
  private checkFrameRate(dt: number, phase: RoundStats['phase']): void {
    if (this.resolutionChecked || phase !== 'running' || document.visibilityState !== 'visible') return;
    this.frameTimes.push(dt);
    if (this.frameTimes.length < 45) return;
    const sorted = [...this.frameTimes].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
    this.resolutionChecked = true;
    if (median > 0.028 && this.scene?.lowerResolution()) console.info('[kasgames] slow frames, 3D scene now at pixel ratio 1', Math.round(median * 1000), 'ms');
  }

  /** Displayed count: counts up quickly instead of jumping when a block confirms several pulls at once (ADR 0029). */
  private shownMine = 0;

  private updateText(s: RoundStats, ghost: number, dt = 0): void {
    const target = s.counted;
    if (this.reduceMotion || target <= this.shownMine) this.shownMine = target;
    else this.shownMine = Math.min(target, this.shownMine + Math.max(1, Math.ceil((target - this.shownMine) * Math.min(1, dt * 12))));
    this.text('mine', formatNumber(this.shownMine));
    // Sent, but not in a block yet: shows that every press goes out right away
    const onTheWay = s.inflight + this.round.waitingShots.length;
    this.text('pending', s.phase !== 'countdown' && onTheWay > 0 ? `+${formatNumber(onTheWay)} on the way` : '');
    this.text('ghost', formatNumber(ghost));
    this.text('sent', formatNumber(s.sent));
    this.text('inflight', formatNumber(s.inflight));
    this.text('blocktime', s.medianBlockTime == null ? '–' : formatMs(s.medianBlockTime));
    this.text('lanes', formatNumber(s.activeLanes));
    const bps = this.chain.blocksPerSecond();
    this.text('bps', bps == null ? '–' : formatNumber(bps, 1));
    if (s.phase === 'countdown') {
      this.text('countdown', countdownNumber(s.countdownSeconds));
      this.el.dataset.phase = 'countdown';
    } else if (s.phase === 'running') {
      this.text('clock', String(Math.ceil(s.secondsLeft)));
      this.text('clockLabel', 'seconds');
      this.text('phase', s.capReached ? '300 pulls sent. More do not count.' : 'Pull!');
      this.el.dataset.phase = 'running';
    } else {
      this.text('clock', '0');
      this.text('clockLabel', "time's up");
      this.text('phase', "Time's up! Your last pulls are landing in blocks …");
      this.el.dataset.phase = 'grace';
    }
  }

  private stepRope(dt: number, target: number): void {
    if (this.reduceMotion) {
      this.ropeX = target;
      this.ropeV = 0;
      return;
    }
    // critically damped spring: smooths the jumps when several pulls land in the same block
    const omega = 6;
    const a = omega * omega * (target - this.ropeX) - 2 * omega * this.ropeV;
    this.ropeV += a * dt;
    this.ropeX += this.ropeV * dt;
  }

  /** New blocks with own pulls and new pulls of the personal best make the respective team jerk. */
  private yankFigures(ghost: number): void {
    const blocks = this.round.recentBlocks;
    let mine = 0;
    for (let i = blocks.length - 1; i >= 0; i--) {
      const b = blocks[i];
      if (!b || b.seq <= this.yankSeq) break;
      mine += b.mine;
    }
    const newest = blocks[blocks.length - 1];
    if (newest) this.yankSeq = newest.seq;
    if (mine) this.scene?.yank('mine', mine);
    if (ghost > this.lastGhost) this.scene?.yank('theirs', ghost - this.lastGhost);
    this.lastGhost = ghost;
  }

  private drawRope(): void {
    const { ctx, width: w } = this.rope;
    const h = ROPE_HEIGHT;
    const p = this.palette;
    const reach = w * 0.3;
    // positive = the rope moves towards one's own side (left)
    const shift = -this.ropeX * reach;
    const cx = w / 2;
    const y = h / 2 + 6;
    ctx.clearRect(0, 0, w, h);

    // centre line and winning lines
    ctx.strokeStyle = p.line;
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 6]);
    ctx.beginPath();
    ctx.moveTo(cx, 10);
    ctx.lineTo(cx, h - 10);
    ctx.stroke();
    ctx.setLineDash([]);
    for (const [x, color] of [
      [cx - reach, p.accent],
      [cx + reach, p.ghost],
    ] as const) {
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.5;
      ctx.beginPath();
      ctx.moveTo(x, 18);
      ctx.lineTo(x, h - 18);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // rope with a twisted texture that moves along
    ctx.lineCap = 'round';
    ctx.strokeStyle = p.rope;
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.moveTo(-20, y);
    ctx.lineTo(w + 20, y);
    ctx.stroke();
    ctx.save();
    ctx.beginPath();
    ctx.rect(-20, y - 6, w + 40, 12);
    ctx.clip();
    ctx.strokeStyle = p.ropeDark;
    ctx.lineWidth = 2.5;
    const step = 12;
    const start = (((shift % step) + step) % step) - step - 20;
    for (let x = start; x < w + 20; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, y - 7);
      ctx.lineTo(x + 7, y + 7);
      ctx.stroke();
    }
    ctx.restore();

    // marker in the middle of the rope
    const mx = cx + shift;
    ctx.fillStyle = p.accent;
    ctx.fillRect(mx - 3, y - 30, 6, 46);
    ctx.beginPath();
    ctx.moveTo(mx + 3, y - 30);
    ctx.lineTo(mx + 24, y - 22);
    ctx.lineTo(mx + 3, y - 14);
    ctx.closePath();
    ctx.fill();

    // handles at the ends, move along a bit but stay fully in view
    const grip = Math.max(-5, Math.min(5, shift * 0.15));
    ctx.fillStyle = p.accent;
    ctx.beginPath();
    ctx.arc(14 + grip, y, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = p.ghost;
    ctx.beginPath();
    ctx.arc(w - 14 + grip, y, 9, 0, Math.PI * 2);
    ctx.fill();
  }

  private drawBand(dt: number): void {
    const { ctx, width: w } = this.band;
    const h = BAND_HEIGHT;
    const p = this.palette;
    const blocks = this.round.recentBlocks;
    const newest = blocks[blocks.length - 1];
    if (newest && newest.seq !== this.lastSeq) {
      if (this.lastSeq >= 0) this.bandScroll += (newest.seq - this.lastSeq) * BLOCK_PITCH;
      this.lastSeq = newest.seq;
    }
    this.bandScroll = this.reduceMotion ? 0 : this.bandScroll * Math.exp(-dt * 10);
    ctx.clearRect(0, 0, w, h);
    const base = h - 8;
    ctx.fillStyle = p.line;
    ctx.fillRect(0, base + 2, w, 1);
    for (let i = blocks.length - 1; i >= 0; i--) {
      const b = blocks[i];
      if (!b || !newest) continue;
      const x = w - 10 - (newest.seq - b.seq) * BLOCK_PITCH + this.bandScroll;
      if (x < -BLOCK_SIZE) break;
      if (b.mine > 0) {
        // make batching visible: the more own pulls in the block, the taller
        const bh = BLOCK_SIZE + Math.min(b.mine, 9) * 4;
        ctx.fillStyle = p.accent;
        ctx.fillRect(x, base - bh, BLOCK_SIZE, bh);
      } else {
        ctx.fillStyle = p.mute;
        ctx.globalAlpha = 0.45;
        ctx.fillRect(x, base - BLOCK_SIZE, BLOCK_SIZE, BLOCK_SIZE);
        ctx.globalAlpha = 1;
      }
    }
  }
}
