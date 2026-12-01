import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { claimUnnamed, GALLERY_BOARD, loadBoard, recordBoard, TUG_BOARD, type GalleryEntry, type TugEntry } from '../src/game/localBoard';
import { stubLocalStorage } from './memoryStorage';

describe('Leaderboard in the browser (ADR 0020, 0023)', () => {
  let store: Map<string, string>;
  beforeEach(() => (store = stubLocalStorage()));
  afterEach(() => vi.unstubAllGlobals());

  const shot = (name: string, points: number, at: number): GalleryEntry => ({ name, points, hits: 1, shots: 2, accuracy: 0.5, at });
  const tug = (name: string, pulls: number, at: number): TugEntry => ({ name, pulls, at });

  it('keeps the best 10 with names and reports the place', () => {
    expect(recordBoard(GALLERY_BOARD, shot('Ann', 100, 1), 'x')).toMatchObject({ rank: 1 });
    expect(recordBoard(GALLERY_BOARD, shot('Ben', 80, 2), 'x')).toMatchObject({ rank: 2 });
    expect(recordBoard(GALLERY_BOARD, shot('Ben', 120, 3), 'x')).toMatchObject({ rank: 1 });
    for (let i = 0; i < 8; i++) recordBoard(GALLERY_BOARD, shot('Cy', 90 + i, 10 + i), 'x');
    expect(loadBoard(GALLERY_BOARD, 'x')).toHaveLength(10);
    expect(recordBoard(GALLERY_BOARD, shot('Dee', 10, 50), 'x')).toMatchObject({ rank: null });
    // tie: the older round comes first
    const tie = recordBoard(GALLERY_BOARD, shot('Eve', 100, 60), 'x');
    expect(tie.top.findIndex((x) => x.at === 1)).toBeLessThan(tie.top.findIndex((x) => x.at === 60));
    expect(new Set(loadBoard(GALLERY_BOARD, 'x').map((x) => x.name))).toEqual(new Set(['Ann', 'Ben', 'Cy', 'Eve']));
    expect(loadBoard(GALLERY_BOARD, 'y')).toEqual([]);
  });

  it('has its own list for Tug of War; the new entry is the same object', () => {
    const entry = tug('Ann', 188, 5);
    const rec = recordBoard(TUG_BOARD, entry, 'x');
    expect(rec.top[0]).toBe(entry);
    expect(loadBoard(TUG_BOARD, 'x')).toEqual([entry]);
    expect(loadBoard(GALLERY_BOARD, 'x')).toEqual([]);
  });

  it('reads old entries without names and survives broken entries', () => {
    store.set('blocktug-gallery-top-x', '[{"points":"viel"},{"points":5,"hits":1,"shots":1,"accuracy":1,"at":1}]');
    expect(loadBoard(GALLERY_BOARD, 'x')).toEqual([{ name: '', points: 5, hits: 1, shots: 1, accuracy: 1, at: 1 }]);
    store.set('blocktug-gallery-top-x', 'not json');
    expect(loadBoard(GALLERY_BOARD, 'x')).toEqual([]);
  });

  it('gives entries without a name to the first name', () => {
    store.set('blocktug-gallery-top-x', JSON.stringify([{ points: 50, hits: 1, shots: 1, accuracy: 1, at: 1 }, shot('Ben', 40, 2)]));
    expect(claimUnnamed(GALLERY_BOARD, 'Ann', 'x')).toHaveLength(1);
    expect(loadBoard(GALLERY_BOARD, 'x').map((x) => x.name)).toEqual(['Ann', 'Ben']);
    expect(claimUnnamed(GALLERY_BOARD, 'Cy', 'x')).toHaveLength(0);
  });
});
