import type { BoardOutcome } from '../game/game';
import { BLOCKHUNT_BOARD, GALLERY_BOARD, loadBoard, REFLEX_BOARD, TUG_BOARD, type BlockHuntEntry, type BoardEntry, type GalleryEntry, type ReflexEntry, type TugEntry } from '../game/localBoard';
import { count, escapeHtml as e, formatNumber, formatShortDate } from '../lib/format';

export const tugScore = (entry: TugEntry): string => count(entry.pulls, 'pull', 'pulls');
export const galleryScore = (entry: GalleryEntry): string => count(entry.points, 'point', 'points');
export const galleryAccuracy = (entry: GalleryEntry): string =>
  `${formatNumber(entry.hits)} of ${formatNumber(entry.shots)} hit · ${formatNumber(entry.accuracy * 100)} %`;
/** Block Hunt (ADR 0042): points, with hits and golden blocks below */
export const blockHuntScore = (entry: BlockHuntEntry): string => count(entry.points, 'point', 'points');
export const blockHuntHits = (entry: BlockHuntEntry): string => `${formatNumber(entry.hits)} hits · ${formatNumber(entry.golden)} golden`;
/** Reflex (ADR 0041): average reaction, lower is better */
export const reflexAverage = (entry: ReflexEntry): string => `${formatNumber(entry.avgMs)} ms`;
export const reflexBestTry = (entry: ReflexEntry): string => `best try ${formatNumber(entry.bestMs)} ms`;

interface PublicScore extends BoardEntry {
  score: number;
}

export type BoardGame = 'gallery' | 'tug' | 'reflex' | 'blockhunt';
const BOARD_GAMES = ['gallery', 'tug', 'reflex', 'blockhunt'] as const;
const gameLabels = { gallery: 'Shooting Gallery', tug: 'Tug of War', reflex: 'Reflex', blockhunt: 'Block Hunt' } as const;

export function boardGameOf(value: string | null | undefined): BoardGame {
  return value === 'tug' || value === 'reflex' || value === 'blockhunt' ? value : 'gallery';
}
const REFRESH_MS = 5000;

function board(title: string, id: string, list: string): string {
  return `<section class="card" aria-labelledby="${id}">
    <h2 id="${id}">${title}</h2>
    ${list || '<p class="note">No scores yet.</p>'}
  </section>`;
}

export function leaderboardsView(network?: string): string {
  const gallery = loadBoard(GALLERY_BOARD, network);
  const tug = loadBoard(TUG_BOARD, network);
  const reflex = loadBoard(REFLEX_BOARD, network);
  const hunt = loadBoard(BLOCKHUNT_BOARD, network);
  return board('Shooting Gallery', 'gallery-board-title', leaderboardList(gallery, galleryScore, galleryAccuracy)) +
    board('Tug of War', 'tug-board-title', leaderboardList(tug, tugScore)) +
    board('Reflex', 'reflex-board-title', leaderboardList(reflex, reflexAverage, reflexBestTry)) +
    board('Block Hunt', 'blockhunt-board-title', leaderboardList(hunt, blockHuntScore, blockHuntHits));
}

function parsePublicScores(value: unknown): PublicScore[] {
  if (!Array.isArray(value) || value.length > 20) throw new Error('Invalid leaderboard');
  return value.map((entry) => {
    if (typeof entry?.name !== 'string' || typeof entry?.playedAt !== 'string' ||
      !Number.isSafeInteger(entry.score) || entry.score < 0) throw new Error('Invalid leaderboard score');
    const at = Date.parse(entry.playedAt);
    if (!Number.isFinite(at)) throw new Error('Invalid leaderboard date');
    return { name: entry.name, score: entry.score, at };
  });
}

export async function renderPublicLeaderboards(
  grid: HTMLElement,
  game: BoardGame = 'gallery',
  page = 1,
  onGameChange?: (game: BoardGame) => void,
): Promise<void> {
  const choose = (selected: BoardGame, selectedPage: number) => {
    if (selected !== game) onGameChange?.(selected);
    void renderPublicLeaderboards(grid, selected, selectedPage, onGameChange);
  };
  grid.innerHTML = `
    <div class="public-board">
      <nav class="board-games" aria-label="Game rankings">
        ${BOARD_GAMES.map((mode) => `<button class="btn ${mode === game ? 'primary' : 'ghost'}" type="button" aria-pressed="${mode === game}" data-board-game="${mode}">${gameLabels[mode]}</button>`).join('')}
      </nav>
      <div class="public-board-content"><p class="note" role="status">Loading ${gameLabels[game]} scores …</p></div>
    </div>`;
  for (const button of grid.querySelectorAll<HTMLButtonElement>('[data-board-game]')) {
    const selected = boardGameOf(button.dataset.boardGame);
    button.addEventListener('click', () => { if (selected !== game) choose(selected, 1); });
  }
  const content = grid.querySelector<HTMLElement>('.public-board-content');
  if (!content) return;
  const dialog = grid.closest('dialog');
  const isOpen = () => content.isConnected && (!dialog || dialog.open);
  const params = new URLSearchParams({ game, page: String(page) });
  let rendered: string | null = null;

  const refresh = async () => {
    try {
      const response = await fetch(`/api/kasgames/leaderboards?${params}`, {
        cache: 'no-cache',
        signal: AbortSignal.timeout(6000),
      });
      if (!response.ok) throw new Error('Leaderboard unavailable');
      const data = await response.json() as { game: unknown; page: unknown; total: number; firstRank: number; hasMore: unknown; entries: unknown };
      if (data.game !== game || data.page !== page || !Number.isSafeInteger(data.total) || data.total < 0 ||
        !Number.isSafeInteger(data.firstRank) || data.firstRank < 1 || typeof data.hasMore !== 'boolean') throw new Error('Invalid leaderboard page');
      const scores = parsePublicScores(data.entries);
      const scoreText = (entry: PublicScore) =>
        game === 'gallery' || game === 'blockhunt' ? count(entry.score, 'point', 'points') : game === 'reflex' ? `${formatNumber(entry.score)} ms` : count(entry.score, 'pull', 'pulls');
      const ranks = scores.length ? `<p class="note">Ranks ${formatNumber(data.firstRank)}–${formatNumber(data.firstRank + scores.length - 1)} of ${formatNumber(data.total)}</p>` : '';
      const controls = page > 1 || data.hasMore ? `
        <nav class="board-pages" aria-label="Leaderboard pages">
          <button class="btn ghost" type="button" data-board-page="${page - 1}" ${page === 1 ? 'disabled' : ''}>Previous</button>
          <span class="note">Page ${formatNumber(page)}</span>
          <button class="btn ghost" type="button" data-board-page="${page + 1}" ${data.hasMore ? '' : 'disabled'}>Next</button>
        </nav>` : '';
      const markup = board(gameLabels[game], `${game}-board-title`, ranks + leaderboardList(scores, scoreText, undefined, undefined, data.firstRank)) + controls;
      if (!isOpen() || rendered === markup) return;
      rendered = markup;
      content.innerHTML = markup;
      for (const button of content.querySelectorAll<HTMLButtonElement>('[data-board-page]')) {
        button.addEventListener('click', () => choose(game, Number(button.dataset.boardPage)));
      }
    } catch {
      if (!isOpen() || rendered !== null) return;
      content.innerHTML = '<p class="note" role="status">The Mainnet scores are temporarily unavailable.</p><button class="btn ghost" type="button">Try again</button>';
      content.querySelector('button')?.addEventListener('click', () => choose(game, page));
    }
  };

  // The indexer can finish verifying a round after the player opens this list.
  const scheduleRefresh = () => {
    if (!isOpen()) return;
    setTimeout(async () => {
      if (!isOpen()) return;
      if (content.ownerDocument.visibilityState === 'visible') await refresh();
      scheduleRefresh();
    }, REFRESH_MS);
  };
  await refresh();
  scheduleRefresh();
}

function leaderboardList<T extends BoardEntry>(
  entries: T[],
  value: (x: T) => string,
  detail?: (x: T) => string,
  highlight?: T | null,
  firstRank = 1,
): string {
  if (!entries.length) return '';
  const rows = entries
    .map(
      (x, i) =>
        `<li${x === highlight ? ' class="me"' : ''}><span class="rank">${formatNumber(firstRank + i)}.</span><span class="who">${e(x.name || '—')}</span><span class="pts">${e(value(x))}</span>${detail ? `<span class="detail">${e(detail(x))}</span>` : ''}<span class="when">${e(formatShortDate(x.at))}</span></li>`,
    )
    .join('');
  return `<ol class="leaderboard" role="list">${rows}</ol>`;
}

/** The current round is highlighted by its entry in the leaderboard. */
export function resultLeaderboard<T extends BoardEntry>(outcome: BoardOutcome<T>, value: (x: T) => string, detail?: (x: T) => string): string {
  if (!outcome.top.length) return '';
  return `<h3 class="lb-title">Leaderboard on this device</h3>${leaderboardList(outcome.top, value, detail, outcome.entry)}`;
}
