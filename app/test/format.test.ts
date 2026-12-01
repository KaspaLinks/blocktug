import { describe, expect, it } from 'vitest';
import { count, formatKas, formatMs, formatNumber, shortAddress } from '../src/lib/format';
import { paymentUri } from '../src/lib/kaspaUri';

describe('Formatting', () => {
  it('KAS in English format (ADR 0022)', () => {
    expect(formatKas(1_000_000_000n, 0)).toBe('10');
    expect(formatKas(998_312_000n)).toBe('9.9831');
    expect(formatKas(164_600n, 5)).toBe('0.00164');
    expect(formatKas(123_456_700_000_000n, 2)).toBe('1,234,567');
    expect(formatNumber(1234.5, 1)).toBe('1,234.5');
  });
  it('singular and plural', () => {
    expect(count(1, 'pull', 'pulls')).toBe('1 pull');
    expect(count(1200, 'pull', 'pulls')).toBe('1,200 pulls');
    expect(count(0, 'shot', 'shots')).toBe('0 shots');
  });
  it('times', () => {
    expect(formatMs(612.4)).toBe('612 ms');
    expect(formatMs(1260)).toBe('1.26 s');
    expect(formatMs(null)).toBe('–');
  });
  it('addresses and payment URI', () => {
    expect(shortAddress('kaspatest:qp8n2k7uklxq4aegau7vawtptkgxsja4kt99lpv6krctwpq8tpc655cyvcmd3')).toBe('kaspatest:qp8n2k…yvcmd3');
    expect(paymentUri('kaspatest:qq', 1_000_000_000n)).toBe('kaspatest:qq?amount=10');
    expect(paymentUri('kaspatest:qq', 150_000_000n)).toBe('kaspatest:qq?amount=1.5');
  });
});
