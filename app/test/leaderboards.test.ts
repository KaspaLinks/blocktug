import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newRoundRanking } from '../src/game/communityStats';
import { Game } from '../src/game/game';
import { GALLERY_BOARD, recordBoard, REFLEX_BOARD, TUG_BOARD } from '../src/game/localBoard';
import { boardGameOf, leaderboardsView, renderPublicLeaderboards } from '../src/ui/leaderboards';
import { homeView } from '../src/ui/views';
import { stubLocalStorage } from './memoryStorage';
import { loadSdkForTests } from './sdk';

const storageNetwork = 'home-leaderboard-test';

describe('leaderboards page', () => {
  beforeEach(() => stubLocalStorage());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('links from the home page without embedding the leaderboards', () => {
    const markup = homeView(new Game({ storageNetwork }));
    expect(markup).toContain('href="./leaderboards/">Leaderboards</a>');
    // Gifts are open to everyone, no preview switch (ADR 0040)
    expect(markup).toContain('data-action="gift-start">Gift a round</button>');
    expect(markup).toContain('Tug of War, Shooting Gallery, Reflex or Block Hunt');
    expect(markup).not.toContain('gallery-board-title');
    expect(markup).not.toContain('tug-board-title');
  });

  it('shows a preview of all four games when visitors open the shared home page', () => {
    const markup = homeView(new Game({ storageNetwork }));
    const previews = [...markup.matchAll(/<figcaption>([^<]+)<\/figcaption>/g)].map((match) => match[1]);
    expect(previews).toEqual(['Shooting Gallery', 'Tug of War', 'Reflex', 'Block Hunt']);
  });

  it('shows an empty state for every game before playing', () => {
    const markup = leaderboardsView(storageNetwork);
    expect(markup).toContain('id="gallery-board-title">Shooting Gallery</h2>');
    expect(markup).toContain('id="tug-board-title">Tug of War</h2>');
    expect(markup).toContain('id="reflex-board-title">Reflex</h2>');
    expect(markup).toContain('id="blockhunt-board-title">Block Hunt</h2>');
    expect(markup.match(/No scores yet\./g)).toHaveLength(4);
  });

  it('ranks Reflex by the lowest average in this browser', () => {
    recordBoard(REFLEX_BOARD, { name: 'Slow', avgMs: 420, bestMs: 300, at: 1 }, storageNetwork);
    recordBoard(REFLEX_BOARD, { name: 'Quick', avgMs: 251, bestMs: 198, at: 2 }, storageNetwork);
    const markup = leaderboardsView(storageNetwork);
    const reflex = markup.slice(markup.indexOf('id="reflex-board-title"'));
    expect(reflex).toMatch(/1\.<\/span><span class="who">Quick<\/span><span class="pts">251 ms/);
    expect(reflex).toMatch(/2\.<\/span><span class="who">Slow<\/span><span class="pts">420 ms/);
    expect(reflex).toContain('best try 198 ms');
  });

  it('reads the game of the leaderboards page from the address', () => {
    expect(boardGameOf('reflex')).toBe('reflex');
    expect(boardGameOf('blockhunt')).toBe('blockhunt');
    expect(boardGameOf('tug')).toBe('tug');
    expect(boardGameOf('gallery')).toBe('gallery');
    expect(boardGameOf('anything')).toBe('gallery');
    expect(boardGameOf(null)).toBe('gallery');
  });

  it('shows the public Reflex ranking in milliseconds', async () => {
    const fetch = vi.fn(async () => Response.json({
      game: 'reflex', page: 1, total: 2, firstRank: 1, hasMore: false,
      entries: [{ name: 'Quick', score: 251, playedAt: '2026-12-01T10:00:00.000Z' }, { name: 'Slow', score: 420, playedAt: '2026-12-01T10:01:00.000Z' }],
    }));
    vi.stubGlobal('fetch', fetch);
    const content = { innerHTML: '', isConnected: true, querySelectorAll: () => [] };
    const grid = { innerHTML: '', querySelectorAll: () => [], querySelector: () => content, closest: () => null };
    await renderPublicLeaderboards(grid as unknown as HTMLElement, 'reflex');
    expect(fetch).toHaveBeenCalledWith('/api/kasgames/leaderboards?game=reflex&page=1', expect.anything());
    expect(grid.innerHTML).toContain('data-board-game="reflex"');
    expect(content.innerHTML).toContain('1.</span><span class="who">Quick</span><span class="pts">251 ms');
    expect(content.innerHTML).toContain('2.</span><span class="who">Slow</span><span class="pts">420 ms');
  });

  it('shows existing scores under the right game in rank order', () => {
    recordBoard(GALLERY_BOARD, { name: 'Satoshi', points: 90, shots: 4, hits: 3, accuracy: 0.75, at: 1 }, storageNetwork);
    recordBoard(GALLERY_BOARD, { name: '<Ace>', points: 150, shots: 5, hits: 5, accuracy: 1, at: 2 }, storageNetwork);
    recordBoard(TUG_BOARD, { name: 'Example', pulls: 72, at: 3 }, storageNetwork);
    recordBoard(TUG_BOARD, { name: 'Other network', pulls: 300, at: 4 }, 'other-network');

    const markup = leaderboardsView(storageNetwork);
    const gallery = markup.slice(0, markup.indexOf('id="tug-board-title"'));
    const tug = markup.slice(markup.indexOf('id="tug-board-title"'));

    expect(gallery).toMatch(/1\.<\/span><span class="who">&lt;Ace&gt;<\/span><span class="pts">150 points/);
    expect(gallery).toMatch(/2\.<\/span><span class="who">Satoshi<\/span><span class="pts">90 points/);
    expect(tug).toMatch(/1\.<\/span><span class="who">Example<\/span><span class="pts">72 pulls/);
    expect(markup).not.toContain('Other network');
  });

  it('uses the same round commitment as the Mainnet server', async () => {
    await loadSdkForTests();
    const ranking = newRoundRanking('sprint', 'Écho');
    expect(ranking.nonce).toMatch(/^[a-f0-9]{32}$/);
    const bytes = JSON.stringify(['KasGames leaderboard v1', 'tug', 'Écho', ranking.nonce]);
    expect(ranking.commitment).toBe(createHash('sha256').update(bytes).digest('hex').slice(0, 32));
    const reflex = newRoundRanking('reflex', 'Écho');
    const reflexBytes = JSON.stringify(['KasGames leaderboard v1', 'reflex', 'Écho', reflex.nonce]);
    expect(reflex.commitment).toBe(createHash('sha256').update(reflexBytes).digest('hex').slice(0, 32));
  });

  it('shows the selected game and correct rank even on a later page with a zero score', async () => {
    vi.useFakeTimers();
    const playedAt = '2026-12-01T10:00:00.000Z';
    const fetch = vi.fn(async () => Response.json({
      game: 'gallery', page: 2, total: 22, firstRank: 21, hasMore: false,
      entries: [{ name: '<Ace>', score: 150, playedAt }, { name: 'Satoshi', score: 0, playedAt }],
    }));
    vi.stubGlobal('fetch', fetch);
    const content = { innerHTML: '', isConnected: true, querySelectorAll: () => [] };
    const grid = { innerHTML: '', querySelectorAll: () => [], querySelector: () => content, closest: () => null };
    await renderPublicLeaderboards(grid as unknown as HTMLElement, 'gallery', 2);
    expect(fetch).toHaveBeenCalledWith('/api/kasgames/leaderboards?game=gallery&page=2', expect.anything());
    expect(content.innerHTML).toContain('21.</span><span class="who">&lt;Ace&gt;</span><span class="pts">150 points');
    expect(content.innerHTML).toContain('22.</span><span class="who">Satoshi</span><span class="pts">0 points');
    expect(content.innerHTML).toContain('Ranks 21–22 of 22');
    expect(content.innerHTML).not.toContain('Tug of War');
  });

  it('updates an open board after verification and retains it during a temporary error', async () => {
    vi.useFakeTimers();
    const page = { game: 'gallery', page: 1, total: 0, firstRank: 1, hasMore: false, entries: [] };
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json(page))
      .mockResolvedValueOnce(Response.json({
        ...page, total: 1, entries: [{ name: 'Tim', score: 738, playedAt: '2026-12-01T15:59:06.302Z' }],
      }))
      .mockResolvedValueOnce(new Response(null, { status: 503 }));
    vi.stubGlobal('fetch', fetch);
    const ownerDocument = { visibilityState: 'visible' };
    const dialog = { open: true };
    const content = { innerHTML: '', isConnected: true, ownerDocument, querySelectorAll: () => [] };
    const grid = { innerHTML: '', querySelectorAll: () => [], querySelector: () => content, closest: () => dialog };

    await renderPublicLeaderboards(grid as unknown as HTMLElement);
    expect(content.innerHTML).toContain('No scores yet.');
    ownerDocument.visibilityState = 'hidden';
    await vi.advanceTimersByTimeAsync(5000);
    expect(fetch).toHaveBeenCalledTimes(1);
    ownerDocument.visibilityState = 'visible';
    await vi.advanceTimersByTimeAsync(5000);
    expect(content.innerHTML).toContain('Tim</span><span class="pts">738 points');
    await vi.advanceTimersByTimeAsync(5000);
    expect(content.innerHTML).toContain('738 points');
    dialog.open = false;
    await vi.advanceTimersByTimeAsync(20_000);
    expect(fetch).toHaveBeenCalledTimes(3);
  });
});
