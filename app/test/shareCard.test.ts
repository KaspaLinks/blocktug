import { afterEach, describe, expect, it, vi } from 'vitest';
import { shareResult, shareText, xPostUrl, type ShareInput } from '../src/ui/shareCard';

const base: ShareInput = { mode: 'gallery', score: 412, transactions: 31, medianMs: 1110, kind: 'real', name: 'Satoshi', url: 'https://kasgames.kaspalinks.com/' };

describe('share text', () => {
  it('describes a Shooting Gallery round on mainnet', () => {
    expect(shareText(base)).toBe('I scored 412 points in the KasGames Shooting Gallery. 31 Kaspa transactions accepted · 1.11 s median to a block.');
  });

  it('describes Tug of War and never calls testnet or demo transactions real', () => {
    const tug = { ...base, mode: 'sprint' as const, score: 188, transactions: 193, medianMs: 700 };
    expect(shareText(tug)).toBe('I scored 188 pulls in KasGames Tug of War. 193 Kaspa transactions accepted · 700 ms median to a block.');
    expect(shareText({ ...tug, kind: 'testnet' })).toContain('193 Kaspa testnet transactions accepted');
    expect(shareText({ ...tug, kind: 'demo' })).toContain('193 simulated transactions accepted');
  });

  it('leaves out the median when no pull reached a block', () => {
    expect(shareText({ ...base, medianMs: null })).toMatch(/31 Kaspa transactions accepted\.$/);
  });

  it('builds an X post with text and link encoded', () => {
    const url = new URL(xPostUrl(base));
    expect(url.origin).toBe('https://x.com');
    expect(url.searchParams.get('text')).toBe(shareText(base));
    expect(url.searchParams.get('url')).toBe('https://kasgames.kaspalinks.com/');
  });
});

describe('sharing a result image', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function browser(share: (data: ShareData) => Promise<void>) {
    vi.useFakeTimers();
    const ctx = {
      fillRect() {}, fillText() {}, beginPath() {}, moveTo() {}, arcTo() {}, closePath() {}, fill() {},
      measureText: () => ({ width: 60 }),
    };
    const link = { click: vi.fn(), remove: vi.fn() };
    vi.stubGlobal('navigator', { canShare: () => true, share });
    vi.stubGlobal('document', {
      createElement: (tag: string) => tag === 'canvas'
        ? { getContext: () => ctx, toDataURL: () => 'data:image/png;base64,AA==' }
        : link,
      body: { append: vi.fn() },
    });
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:kasgames');
    return link;
  }

  it('passes the PNG to native share during the click', async () => {
    const share = vi.fn<(data: ShareData) => Promise<void>>().mockResolvedValue(undefined);
    const link = browser(share);
    const result = shareResult(base);
    expect(share).toHaveBeenCalledWith({
      files: [expect.objectContaining({ name: 'kasgames-shooting-gallery-412.png', type: 'image/png' })],
      text: expect.stringContaining(base.url),
    });
    await expect(result).resolves.toBe('shared');
    expect(link.click).not.toHaveBeenCalled();
  });

  it.each([['NotAllowedError', 'downloaded'], ['AbortError', 'cancelled']] as const)('handles share rejection %s', async (name, outcome) => {
    const link = browser(() => Promise.reject(new DOMException('Sharing did not complete', name)));
    await expect(shareResult(base)).resolves.toBe(outcome);
    expect(link.click).toHaveBeenCalledTimes(outcome === 'downloaded' ? 1 : 0);
  });
});
