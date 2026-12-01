// Reflex round on screen (ADR 0041): one big pad. Dark while waiting, green on the signal.
// After each tap it shows the reaction next to Kaspa's time to a block for that very tap.
import { REFLEX_PAUSE_MS, REFLEX_PENALTY_MS, REFLEX_TRIES, reflexScore, type ReflexRound, type ReflexTry } from '../game/reflexRound';
import type { Chain } from '../chain/chainWatcher';
import { escapeHtml as e, formatMs, formatNumber } from '../lib/format';
import { ReflexBand } from './reflexBand';

function tryLine(t: ReflexTry): string {
  if (t.falseStart) return '<strong>Too early!</strong><span>Wait for green. That try counts 1 second.</span>';
  if (t.missed) return '<strong>Missed</strong><span>No tap in time. That try counts 1 second.</span>';
  const blocks = t.blocksDuring === 1 ? '1 block' : `${formatNumber(t.blocksDuring)} blocks`;
  const kaspa = t.error
    ? `The transaction failed: ${e(t.error)}`
    : t.blockMs === null
      ? 'Your tap is on its way into a block …'
      : `Kaspa had your tap in a block after <b>${e(formatMs(t.blockMs))}</b>.`;
  return `<strong>${formatNumber(t.reactionMs ?? 0)} ms</strong><span>Kaspa made ${blocks} while you reacted.</span><span>${kaspa}</span>`;
}

export class ReflexView {
  private readonly el: HTMLElement;
  private readonly pad: HTMLButtonElement;
  private readonly off: () => void;
  private readonly onKey: (ev: KeyboardEvent) => void;
  private readonly onDown: (ev: PointerEvent) => void;
  private readonly band: ReflexBand | null;

  constructor(host: HTMLElement, private readonly round: ReflexRound, chain: Chain) {
    host.innerHTML = `
      <section class="reflex" aria-label="Reflex round">
        <div class="reflex-head">
          <div><span class="label">Try</span><span class="num" data-r="try">1</span><span class="label">of ${REFLEX_TRIES}</span></div>
          <div><span class="label">Average so far</span><span class="num" data-r="avg">–</span></div>
          <div><span class="label">Best</span><span class="num" data-r="best">–</span></div>
        </div>
        <button class="reflex-pad" type="button" data-r="pad" data-phase="waiting">
          <span class="reflex-call" data-r="call">Wait for green …</span>
          <span class="reflex-detail" data-r="detail"></span>
          <span class="reflex-next" data-r="next" hidden><span data-r="nextText">Next try · tap to go on</span><i data-r="nextBar"></i></span>
          <canvas class="reflex-band" aria-hidden="true"></canvas>
        </button>
        <p class="reflex-legend"><i class="lg-block"></i>Kaspa blocks <i class="lg-reaction"></i>made while you reacted <i class="lg-mine"></i>the block with your tap <i class="lg-again"></i>your tap again in a parallel block</p>
        <ol class="reflex-tries" data-r="tries" aria-label="Your tries"></ol>
        <p class="hint">Tap the pad or press Space when it turns green. Every valid tap is a real Kaspa transaction. Too early or too late counts ${formatNumber(REFLEX_PENALTY_MS)} ms.</p>
      </section>`;
    this.el = host.querySelector('.reflex') as HTMLElement;
    this.pad = this.el.querySelector('[data-r="pad"]') as HTMLButtonElement;
    this.onDown = (ev) => {
      ev.preventDefault();
      this.round.input(ev.timeStamp || performance.now());
    };
    this.onKey = (ev) => {
      if (ev.code !== 'Space' && ev.code !== 'Enter') return;
      ev.preventDefault();
      if (!ev.repeat) this.round.input(ev.timeStamp || performance.now());
    };
    this.pad.addEventListener('pointerdown', this.onDown);
    this.pad.addEventListener('contextmenu', (ev) => ev.preventDefault());
    window.addEventListener('keydown', this.onKey);
    this.off = round.subscribe(() => this.update());
    const canvas = this.el.querySelector<HTMLCanvasElement>('.reflex-band');
    let band: ReflexBand | null = null;
    try {
      band = canvas ? new ReflexBand(canvas, round, chain) : null;
    } catch {
      // no canvas: the round works without the band
    }
    this.band = band;
    this.update();
  }

  private text(name: string, html: string): void {
    const node = this.el.querySelector(`[data-r="${name}"]`);
    if (node && node.innerHTML !== html) node.innerHTML = html;
  }

  private shownFor = -1;

  /** While a try's result is up: say what comes next and let a bar run down. */
  private updateNext(): void {
    const r = this.round;
    const next = this.el.querySelector<HTMLElement>('[data-r="next"]');
    const bar = this.el.querySelector<HTMLElement>('[data-r="nextBar"]');
    if (!next || !bar) return;
    const shown = r.phase === 'shown';
    next.hidden = !shown;
    if (!shown || this.shownFor === r.tries.length) return;
    this.shownFor = r.tries.length;
    this.text('nextText', r.tries.length >= REFLEX_TRIES ? 'Results next · tap to go on' : 'Next try · tap to go on');
    // Restart the bar's animation for this try
    bar.style.animation = 'none';
    void bar.offsetWidth;
    bar.style.animation = '';
    bar.style.animationDuration = `${REFLEX_PAUSE_MS}ms`;
  }

  private update(): void {
    const r = this.round;
    this.updateNext();
    const last = r.tries[r.tries.length - 1];
    this.pad.dataset.phase = r.phase === 'shown' && last && (last.falseStart || last.missed) ? 'foul' : r.phase;
    const current = Math.min(REFLEX_TRIES, r.tries.length + (r.phase === 'waiting' || r.phase === 'go' ? 1 : 0));
    this.text('try', formatNumber(Math.max(1, current)));
    if (r.tries.length) {
      const { avgMs, bestMs } = reflexScore(r.tries);
      this.text('avg', `${formatNumber(avgMs)} ms`);
      this.text('best', bestMs === null ? '–' : `${formatNumber(bestMs)} ms`);
    }
    switch (r.phase) {
      case 'waiting':
        this.text('call', 'Wait for green …');
        this.text('detail', last ? tryLine(last) : '');
        break;
      case 'go':
        this.text('call', 'TAP!');
        this.text('detail', '');
        break;
      case 'shown':
        this.text('call', '');
        this.text('detail', last ? tryLine(last) : '');
        break;
      default:
        this.text('call', 'Done');
        this.text('detail', 'Waiting for your last taps to land in a block …');
    }
    this.text(
      'tries',
      Array.from({ length: REFLEX_TRIES }, (_, i) => {
        const t = r.tries[i];
        if (!t) return `<li data-s="${i === r.tries.length ? 'now' : 'open'}"></li>`;
        if (t.reactionMs === null) return `<li data-s="foul" title="${t.falseStart ? 'Too early' : 'Missed'}">✕</li>`;
        return `<li data-s="${t.blockMs === null ? 'sent' : 'block'}" title="${formatNumber(t.reactionMs)} ms">${formatNumber(t.reactionMs)}</li>`;
      }).join(''),
    );
  }

  destroy(): void {
    this.off();
    this.band?.destroy();
    this.pad.removeEventListener('pointerdown', this.onDown);
    window.removeEventListener('keydown', this.onKey);
    this.round.abort();
  }
}
