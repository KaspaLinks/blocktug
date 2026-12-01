import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkPlayerName, cleanName, loadLastName, nameKey, saveLastName } from '../src/game/playerName';
import { stubLocalStorage } from './memoryStorage';

describe('Player name (ADR 0023)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('tidies up spaces and checks the length', () => {
    expect(cleanName('  Kaspa   Fan  ')).toBe('Kaspa Fan');
    expect(checkPlayerName('  Kaspa   Fan  ')).toEqual({ ok: true, name: 'Kaspa Fan' });
    expect(checkPlayerName('')).toMatchObject({ ok: false, reason: 'Please enter your name.' });
    expect(checkPlayerName('Al')).toMatchObject({ ok: false });
    expect(checkPlayerName('Ali')).toMatchObject({ ok: true, name: 'Ali' });
    expect(checkPlayerName('a'.repeat(16))).toMatchObject({ ok: true });
    expect(checkPlayerName('a'.repeat(17))).toMatchObject({ ok: false });
  });

  it('allows accented letters, digits and _ - . but no links or symbols', () => {
    expect(checkPlayerName('José_99')).toMatchObject({ ok: true });
    expect(checkPlayerName('Zoë-K.')).toMatchObject({ ok: true });
    expect(checkPlayerName('李小龍')).toMatchObject({ ok: true });
    for (const bad of ['<b>Sat</b>', 'kas://x', 'Satoshi 🚀', 'a@b.cd', 'x/y/z'])
      expect(checkPlayerName(bad), bad).toMatchObject({ ok: false, reason: 'Please use only letters, digits, spaces and _ - .' });
  });

  it('compares names case-insensitively', () => {
    expect(nameKey(' Satoshi ')).toBe(nameKey('satoshi'));
  });

  it('remembers the last valid name', () => {
    const store = stubLocalStorage();
    expect(loadLastName()).toBe('');
    saveLastName('Satoshi');
    expect(loadLastName()).toBe('Satoshi');
    store.set('blocktug-player-name', '<x>');
    expect(loadLastName()).toBe('');
  });
});
