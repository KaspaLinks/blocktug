// Game intros (ADR 0043): steps before the first round of every game, then a short summary.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { INTROS, gameIntro, loadIntroSeen, saveIntroSeen, type IntroGame } from '../src/ui/gameIntro';
import { stubLocalStorage } from './memoryStorage';

const GAMES: IntroGame[] = ['gallery', 'sprint', 'reflex', 'blockhunt'];
const START: Record<IntroGame, string> = {
  gallery: 'data-action="round" data-mode="gallery"',
  sprint: 'data-action="round" data-mode="sprint"',
  reflex: 'data-action="reflex-start"',
  blockhunt: 'data-action="round" data-mode="blockhunt"',
};

describe('Game intros', () => {
  beforeEach(() => stubLocalStorage());
  afterEach(() => vi.unstubAllGlobals());

  it.each(GAMES)('walks through the %s steps and starts the round from the last one', (game) => {
    const steps = INTROS[game].steps;
    expect(steps.length).toBeGreaterThanOrEqual(3);
    const first = gameIntro(game, 0);
    expect(first).toContain(`step 1 of ${steps.length}`);
    expect(first).toContain('>Close</button>');
    expect(first).toContain(`data-action="intro" data-game="${game}" data-step="1">Next`);
    expect(first).toContain(`${START[game]}>Skip`);
    const middle = gameIntro(game, 1);
    expect(middle).toContain(`data-action="intro" data-game="${game}" data-step="0">Back`);
    const last = gameIntro(game, steps.length - 1);
    expect(last).toContain(`${START[game]}>Start round`);
    expect(last).not.toContain('>Skip<');
    for (const [i, step] of steps.entries()) {
      expect(gameIntro(game, i)).toContain(step.title);
      expect(step.image.startsWith('data:image/')).toBe(true);
      expect(step.lines.length).toBeGreaterThan(0);
    }
  });

  it('opens a summary with a way back into the steps, and mentions the public leaderboard on Mainnet', () => {
    for (const game of GAMES) {
      const summary = gameIntro(game, -1);
      expect(summary).toContain(`data-action="intro" data-game="${game}" data-step="0">How it works`);
      expect(summary).toContain(`${START[game]}>Start round`);
      expect(summary).not.toContain('public leaderboard');
      expect(gameIntro(game, -1, true)).toContain('public leaderboard');
      expect(gameIntro(game, INTROS[game].steps.length - 1, true)).toContain('public leaderboard');
    }
  });

  it('remembers per game that the intro was seen', () => {
    expect(GAMES.map(loadIntroSeen)).toEqual([false, false, false, false]);
    saveIntroSeen('reflex');
    expect(GAMES.map(loadIntroSeen)).toEqual([false, false, true, false]);
  });
});
