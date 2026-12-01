import { describe, expect, it } from 'vitest';
import type { LastResult } from '../src/game/game';
import { describeFinale } from '../src/ui/roundView';

function result(counted: number, opts: { own?: boolean; previous?: number; interrupted?: boolean } = {}): LastResult {
  const previous = opts.previous ?? 150;
  return {
    score: { counted, inWindow: counted, inGrace: 0, outsideWindow: 0, unconfirmed: 0, failed: 0, sent: counted, blockTimeP50: null, blockTimeP95: null },
    window: { start: 0n, end: 300n, graceEnd: 320n },
    interrupted: opts.interrupted ?? false,
    feesSompi: 0n,
    pulls: [],
    presses: counted,
    startedAt: 0,
    mode: 'sprint',
    playerName: 'Satoshi',
    isNewBest: counted > previous,
    previousBest: { pulls: previous, own: opts.own ?? true },
  };
}

describe('Finale', () => {
  it('celebrates a new personal best', () => {
    expect(describeFinale(result(212, { previous: 200 }), 200)).toEqual({
      outcome: 'win',
      title: 'You won!',
      sub: 'New personal best: 212 pulls, 12 more than before.',
    });
  });

  it('names the starting value on the first sprint', () => {
    expect(describeFinale(result(160, { own: false }), 150).sub).toBe('Starting value beaten: 160 pulls.');
    const lost = describeFinale(result(120, { own: false }), 150);
    expect(lost.outcome).toBe('lose');
    expect(lost.sub).toContain('first personal best');
  });

  it('tells a narrow loss, a clear loss and a tie apart', () => {
    expect(describeFinale(result(195, { previous: 200 }), 200).title).toBe('So close');
    expect(describeFinale(result(150, { previous: 200 }), 200)).toMatchObject({ outcome: 'lose', title: 'Your best still stands' });
    expect(describeFinale(result(200, { previous: 200 }), 200).outcome).toBe('draw');
  });

  it('does not celebrate an interrupted round', () => {
    expect(describeFinale(result(250, { interrupted: true }), 200).outcome).toBe('none');
  });
});
