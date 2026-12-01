import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PERSONAL_BEST } from '../src/config';
import { GALLERY_BOARD, loadBoard } from '../src/game/localBoard';
import { claimLegacyBests, loadGalleryBest, loadPersonalBest, recordGalleryBest, recordSprint } from '../src/game/personalBest';
import { stubLocalStorage } from './memoryStorage';

describe('Personal best per player name (ADR 0023)', () => {
  let store: Map<string, string>;
  beforeEach(() => (store = stubLocalStorage()));
  afterEach(() => vi.unstubAllGlobals());

  it('has its own Tug of War personal best for every name', () => {
    expect(loadPersonalBest('Ann', 'x')).toEqual({ pulls: DEFAULT_PERSONAL_BEST, own: false });
    expect(recordSprint(120, 'Ann', 'x')).toEqual({ previous: { pulls: DEFAULT_PERSONAL_BEST, own: false }, isNewBest: true });
    expect(recordSprint(100, 'ann', 'x')).toEqual({ previous: { pulls: 120, own: true }, isNewBest: false });
    expect(recordSprint(130, ' ANN ', 'x').isNewBest).toBe(true);
    expect(loadPersonalBest('Ann', 'x')).toEqual({ pulls: 130, own: true });
    expect(loadPersonalBest('Ben', 'x')).toEqual({ pulls: DEFAULT_PERSONAL_BEST, own: false });
    expect(loadPersonalBest('Ann', 'y').own).toBe(false);
  });

  it('counts nothing without a name', () => {
    expect(recordSprint(200, '', 'x').isNewBest).toBe(false);
    expect(loadPersonalBest('', 'x').own).toBe(false);
  });

  it('keeps the Shooting Gallery personal best per name as well', () => {
    expect(loadGalleryBest('Ann', 'x')).toBeNull();
    expect(recordGalleryBest(300, 'Ann', 'x')).toEqual({ previousBest: null, isNewBest: true });
    expect(recordGalleryBest(250, 'Ann', 'x')).toEqual({ previousBest: 300, isNewBest: false });
    expect(recordGalleryBest(0, 'Ben', 'x').isNewBest).toBe(false);
    expect(loadGalleryBest('Ben', 'x')).toBeNull();
  });

  it('hands the old personal bests without a name to the first name exactly once', () => {
    store.set('blocktug-best-x', '188');
    store.set('blocktug-gallery-top-x', JSON.stringify([{ points: 320, hits: 24, shots: 95, accuracy: 0.25, at: 1 }, { points: 138, hits: 17, shots: 90, accuracy: 0.19, at: 2 }]));
    claimLegacyBests('Satoshi', 'x');
    expect(loadPersonalBest('Satoshi', 'x')).toEqual({ pulls: 188, own: true });
    expect(loadGalleryBest('Satoshi', 'x')).toBe(320);
    expect(loadBoard(GALLERY_BOARD, 'x').map((e) => e.name)).toEqual(['Satoshi', 'Satoshi']);
    expect(store.has('blocktug-best-x')).toBe(false);
    claimLegacyBests('Ann', 'x');
    expect(loadPersonalBest('Ann', 'x').own).toBe(false);
    expect(loadGalleryBest('Ann', 'x')).toBeNull();
  });
});
