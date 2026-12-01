import { SOMPI_PER_KAS } from '../config';

/** Sompi as an English decimal number, e.g. 998312000n → "9.98312", 123456700000000n → "1,234,567". */
export function formatKas(sompi: bigint, decimals = 4): string {
  const negative = sompi < 0n;
  const abs = negative ? -sompi : sompi;
  const whole = abs / SOMPI_PER_KAS;
  let frac = (abs % SOMPI_PER_KAS).toString().padStart(8, '0').slice(0, decimals);
  frac = frac.replace(/0+$/, '');
  const wholeText = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${negative ? '−' : ''}${wholeText}${frac ? `.${frac}` : ''}`;
}

/** Milliseconds, readable: below one second in ms, otherwise in s with two decimals. */
export function formatMs(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms)) return '–';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

export function formatNumber(n: number, digits = 0): string {
  return n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/** Singular or plural, e.g. plural(1, 'shot', 'shots') */
export function plural(n: number, one: string, many: string): string {
  return n === 1 ? one : many;
}

/** Number with a word, e.g. count(3, 'pull', 'pulls') → "3 pulls" */
export function count(n: number, one: string, many: string): string {
  return `${formatNumber(n)} ${plural(n, one, many)}`;
}

/** Date and time for the UI, e.g. "30 Nov 2026, 14:22" */
export function formatDateTime(ms: number): string {
  return new Date(ms).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/** Short date for leaderboards, e.g. "30 Nov" */
export function formatShortDate(ms: number): string {
  return new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

/** Shortens an address for display: prefix, start and end. */
export function shortAddress(address: string): string {
  const [prefix, rest] = address.includes(':') ? address.split(':', 2) as [string, string] : ['', address];
  if (rest.length <= 14) return address;
  return `${prefix ? `${prefix}:` : ''}${rest.slice(0, 6)}…${rest.slice(-6)}`;
}

export function shortTxId(id: string): string {
  return id.length > 16 ? `${id.slice(0, 8)}…${id.slice(-8)}` : id;
}

export function escapeHtml(value: unknown): string {
  return String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);
}

export function toHex(text: string): string {
  return Array.from(new TextEncoder().encode(text), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function percentile(values: number[], p: number): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] ?? null;
}

export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function errorText(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}
