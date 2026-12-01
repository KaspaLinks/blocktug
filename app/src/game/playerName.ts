// Player name (glossary, ADR 0023): entered before the deposit, not unique and never put on the chain.

export const NAME_MIN = 3;
export const NAME_MAX = 16;
/** Letters (including accented ones), digits, space, underscore, hyphen, dot */
const ALLOWED = /^[\p{L}\p{N} _.-]+$/u;
const LAST_NAME_KEY = 'blocktug-player-name';

export type NameCheck = { ok: true; name: string } | { ok: false; reason: string };

/** Remove spaces at the edges, collapse several in a row into one, normalise Unicode. */
export function cleanName(input: string): string {
  return input.normalize('NFC').trim().replace(/\s+/g, ' ');
}

export function checkPlayerName(input: string): NameCheck {
  const name = cleanName(input);
  if (!name) return { ok: false, reason: 'Please enter your name.' };
  const length = [...name].length;
  if (length < NAME_MIN) return { ok: false, reason: `Your name needs at least ${NAME_MIN} characters.` };
  if (length > NAME_MAX) return { ok: false, reason: `Your name can have at most ${NAME_MAX} characters.` };
  if (!ALLOWED.test(name)) return { ok: false, reason: 'Please use only letters, digits, spaces and _ - .' };
  return { ok: true, name };
}

/** Key for personal bests: "Satoshi" and "satoshi" are the same player. */
export function nameKey(name: string): string {
  return cleanName(name).toLowerCase();
}

/** The name last used in this browser, for prefilling. Empty if there is no valid one. */
export function loadLastName(): string {
  try {
    const raw = localStorage.getItem(LAST_NAME_KEY);
    if (raw) {
      const check = checkPlayerName(raw);
      if (check.ok) return check.name;
    }
  } catch {
    // Storage not available
  }
  return '';
}

export function saveLastName(name: string): void {
  try {
    localStorage.setItem(LAST_NAME_KEY, name);
  } catch {
    // Storage not available: the name still applies to this session
  }
}
