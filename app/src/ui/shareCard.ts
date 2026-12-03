// Share card after a round (ADR 0039): an image with the result plus a short text,
// so players can post it. Everything is drawn in the browser; nothing is uploaded.
import { IS_MAINNET } from '../config';
import type { Game, LastResult } from '../game/game';
import type { PullLog } from '../game/pullLog';
import { formatMs, formatNumber, plural } from '../lib/format';

export interface ShareInput {
  mode: 'gallery' | 'sprint' | 'blockhunt';
  score: number;
  transactions: number;
  medianMs: number | null;
  /** real = mainnet, testnet = Testnet-10, demo = simulated chain of the dev server */
  kind: 'real' | 'testnet' | 'demo';
  name: string;
  url: string;
}

const W = 1200;
const H = 630;
const KASGAMES_URL = 'https://kasgames.kaspalinks.com/';
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const C = { bg: '#0b1215', surface: '#121c20', line: '#22323a', ink: '#e6eef0', mute: '#93a6ad', accent: '#49eacb', gold: '#f2b632' };

export function shareInputFor(game: Game, r: LastResult, log: PullLog): ShareInput {
  return {
    mode: r.mode,
    score: r.mode === 'gallery' && r.gallery ? r.gallery.score.points : r.mode === 'blockhunt' && r.hunt ? r.hunt.score.points : r.score.counted,
    transactions: log.accepted,
    medianMs: log.medianMs,
    kind: game.demo ? 'demo' : IS_MAINNET ? 'real' : 'testnet',
    name: r.playerName,
    url: KASGAMES_URL,
  };
}

function transactionCount(x: ShareInput): string {
  const kind = x.kind === 'real' ? 'Kaspa' : x.kind === 'testnet' ? 'Kaspa testnet' : 'simulated';
  return `${formatNumber(x.transactions)} ${kind} ${plural(x.transactions, 'transaction', 'transactions')}`;
}

/** The text that goes with the image (and into the X post). */
export function shareText(x: ShareInput): string {
  const score = x.mode === 'blockhunt'
    ? `I scored ${formatNumber(x.score)} ${plural(x.score, 'point', 'points')} in KasGames Block Hunt, shooting Kaspa's own blocks.`
    : x.mode === 'gallery'
    ? `I scored ${formatNumber(x.score)} ${plural(x.score, 'point', 'points')} in the KasGames Shooting Gallery.`
    : `I scored ${formatNumber(x.score)} ${plural(x.score, 'pull', 'pulls')} in KasGames Tug of War.`;
  const median = x.medianMs === null ? '' : ` · ${formatMs(x.medianMs)} median to a block`;
  return `${score} ${transactionCount(x)} accepted${median}.`;
}

export function xPostUrl(x: ShareInput): string {
  return `https://x.com/intent/post?text=${encodeURIComponent(shareText(x))}&url=${encodeURIComponent(x.url)}`;
}

/** Draws the share card (1200 × 630, the usual size for link previews). */
export function drawShareCard(x: ShareInput): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas not available');
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, H);

  // Brand and game
  ctx.textBaseline = 'alphabetic';
  ctx.font = `800 46px ${FONT}`;
  ctx.fillStyle = C.ink;
  ctx.fillText('Kas', 64, 96);
  ctx.fillStyle = C.accent;
  ctx.fillText('Games', 64 + ctx.measureText('Kas').width, 96);
  ctx.font = `700 24px ${FONT}`;
  ctx.fillStyle = C.mute;
  ctx.textAlign = 'right';
  ctx.fillText(x.mode === 'gallery' ? 'SHOOTING GALLERY' : x.mode === 'blockhunt' ? 'BLOCK HUNT' : 'TUG OF WAR', W - 64, 92);
  ctx.textAlign = 'left';

  // Score
  if (x.name) {
    ctx.font = `600 32px ${FONT}`;
    ctx.fillStyle = C.ink;
    ctx.fillText(x.name, 64, 190);
  }
  ctx.font = `900 170px ${FONT}`;
  ctx.fillStyle = x.mode === 'sprint' ? C.accent : C.gold;
  const score = formatNumber(x.score);
  ctx.fillText(score, 58, 350);
  const scoreWidth = ctx.measureText(score).width;
  ctx.font = `600 40px ${FONT}`;
  ctx.fillStyle = C.mute;
  ctx.fillText(x.mode === 'sprint' ? plural(x.score, 'pull', 'pulls') : plural(x.score, 'point', 'points'), 58 + scoreWidth + 18, 350);

  ctx.font = `700 36px ${FONT}`;
  ctx.fillStyle = C.ink;
  ctx.fillText(`${transactionCount(x)} accepted`, 64, 430, 684);
  if (x.medianMs !== null) {
    ctx.font = `500 30px ${FONT}`;
    ctx.fillStyle = C.mute;
    ctx.fillText(`${formatMs(x.medianMs)} median from click to block`, 64, 478);
  }

  // One square per transaction, like the pull log
  const box = { x: 780, y: 140, w: 356, h: 340 };
  ctx.fillStyle = C.surface;
  roundRect(ctx, box.x, box.y, box.w, box.h, 18);
  ctx.fill();
  const n = Math.min(x.transactions, 300);
  if (n > 0) {
    const inner = { w: box.w - 40, h: box.h - 40 };
    const cols = Math.max(1, Math.ceil(Math.sqrt((n * inner.w) / inner.h)));
    const rows = Math.ceil(n / cols);
    const cell = Math.min(inner.w / cols, inner.h / rows);
    const size = Math.max(2, cell * 0.78);
    const left = box.x + 20 + (inner.w - cols * cell) / 2;
    const top = box.y + 20 + (inner.h - rows * cell) / 2;
    ctx.fillStyle = C.accent;
    for (let i = 0; i < n; i++) {
      roundRect(ctx, left + (i % cols) * cell, top + Math.floor(i / cols) * cell, size, size, Math.min(4, size / 4));
      ctx.fill();
    }
  }

  // Footer
  ctx.fillStyle = C.line;
  ctx.fillRect(64, 536, W - 128, 2);
  ctx.font = `700 30px ${FONT}`;
  ctx.fillStyle = C.accent;
  ctx.fillText(x.url.replace(/^https?:\/\//, '').replace(/\/$/, ''), 64, 588, 418);
  ctx.font = `500 22px ${FONT}`;
  ctx.fillStyle = C.mute;
  ctx.textAlign = 'right';
  ctx.fillText('Tug of War & Shooting Gallery on Kaspa', W - 64, 586, 620);
  ctx.textAlign = 'left';
  return canvas;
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

/** True where the browser can share an image file directly (mostly phones). */
export function canShareImage(file?: File): boolean {
  try {
    return typeof navigator !== 'undefined' && typeof navigator.share === 'function' && typeof navigator.canShare === 'function'
      && navigator.canShare({ files: [file ?? new File([''], 'kasgames.png', { type: 'image/png' })] });
  } catch {
    return false;
  }
}

/** Opens the share sheet with image and text, or downloads the image where sharing files is not possible. */
export async function shareResult(x: ShareInput): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const canvas = drawShareCard(x);
  // Create the file before yielding so native share runs during the user's click.
  const png = 'data:image/png;base64,';
  const data = canvas.toDataURL('image/png');
  if (!data.startsWith(png)) throw new Error('Could not create the image');
  const bytes = Uint8Array.from(atob(data.slice(png.length)), (char) => char.charCodeAt(0));
  const fileName = `kasgames-${x.mode === 'gallery' ? 'shooting-gallery' : x.mode === 'blockhunt' ? 'block-hunt' : 'tug-of-war'}-${x.score}.png`;
  const file = new File([bytes], fileName, { type: 'image/png' });
  if (canShareImage(file)) {
    try {
      await navigator.share({ files: [file], text: `${shareText(x)} ${x.url}` });
      return 'shared';
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return 'cancelled';
      // Some platforms reject a supported file when opening the share sheet.
    }
  }
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return 'downloaded';
}
