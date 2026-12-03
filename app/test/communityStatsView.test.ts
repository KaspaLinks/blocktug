import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CommunityStats } from '../src/game/communityStats';
import { Game } from '../src/game/game';
import { homeView, readyView } from '../src/ui/views';
import { stubLocalStorage } from './memoryStorage';

const stats: CommunityStats = {
  rounds: 42, transactions: 987, minerFeesSompi: '123450000',
  averageBlockMs: 456, blockSamples: 12, since: null,
};

describe('community statistics views', () => {
  beforeEach(() => stubLocalStorage());
  afterEach(() => vi.unstubAllGlobals());

  it('shows the same community statistics below the funded session controls', () => {
    const game = new Game({ storageNetwork: 'community-stats-view-test' });
    const home = homeView(game, stats);
    const ready = readyView(game, stats);
    const card = ready.indexOf('data-community-stats');

    expect(ready.indexOf('Choose your game')).toBeLessThan(ready.indexOf('End and pay out'));
    expect(ready.indexOf('End and pay out')).toBeLessThan(card);
    for (const markup of [home, ready]) {
      expect(markup).toContain('KasGames Mainnet activity');
      expect(markup).toContain('<dt>Reported rounds</dt><dd>42</dd>');
      expect(markup).toContain('<dt>Verified transactions</dt><dd>987</dd>');
      expect(markup).toContain('<dt>Miner fees from game moves</dt><dd>1.2345');
      expect(markup).toContain('<dt>Average time to a block</dt><dd>456 ms</dd>');
    }
  });

  it('keeps the statistics slot empty until Mainnet numbers arrive', () => {
    const game = new Game({ storageNetwork: 'community-stats-view-test' });
    expect(readyView(game)).toContain('<div data-community-stats></div>');
    expect(readyView(game)).not.toContain('KasGames Mainnet activity');
  });
});
