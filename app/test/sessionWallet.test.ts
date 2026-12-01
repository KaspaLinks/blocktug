import { beforeAll, describe, expect, it } from 'vitest';
import { DEPOSIT_SOMPI, LANE_COUNT, MIN_LANE_SOMPI, SOMPI_PER_KAS } from '../src/config';
import { kaspa } from '../src/kaspa/sdk';
import { checkReturnAddress } from '../src/wallet/address';
import { LaneExhaustedError, SessionWallet, generatePrivateKeyHex, sumAmounts, type Utxo } from '../src/wallet/sessionWallet';
import { loadSdkForTests } from './sdk';

const RATE = 100;
let wallet: SessionWallet;
let other: string;
const deposit = (amount: bigint, i = 0): Utxo => ({ txId: `ab${i}`.padEnd(64, '0'), index: 0, amount, blockDaaScore: 10n });

beforeAll(() => {
  loadSdkForTests();
  wallet = new SessionWallet('11'.repeat(32));
  other = new SessionWallet('22'.repeat(32)).address;
});

describe('Session wallet', () => {
  it('creates valid testnet keys', () => {
    const hex = generatePrivateKeyHex();
    expect(hex).toMatch(/^[0-9a-f]{64}$/);
    expect(new SessionWallet(hex).address.startsWith('kaspatest:')).toBe(true);
  });

  it('fee with the longest payload "kasgames:shot:99": 1,656 grams, fee = fee rate × mass (ADR 0034)', () => {
    expect(wallet.pullFee(RATE)).toBe(165_600n);
    expect(wallet.pullFee(250)).toBe(414_000n);
    expect(wallet.pullFee(50)).toBe(165_600n); // never below the minimum fee rate
  });

  it('builds a pull as a self-transfer', () => {
    const tip = deposit(110_000_000n);
    const { tx, next } = wallet.buildPull(tip, 164_600n);
    expect(tx.id).toMatch(/^[0-9a-f]{64}$/);
    expect(next).toMatchObject({ txId: tx.id, index: 0, amount: 110_000_000n - 164_600n });
  });

  it('refuses pulls below the lane minimum', () => {
    expect(() => wallet.buildPull(deposit(MIN_LANE_SOMPI + 100_000n), 164_600n)).toThrow(LaneExhaustedError);
  });

  it('splits exactly 10 KAS into 9 equal lanes without a refund', () => {
    const split = wallet.buildSplit([deposit(DEPOSIT_SOMPI)], other, RATE);
    expect(split.lanes).toHaveLength(LANE_COUNT);
    expect(split.refund).toBe(0n);
    expect(new Set(split.lanes.map((l) => l.amount)).size).toBe(1);
    expect(sumAmounts(split.lanes) + split.fee).toBe(DEPOSIT_SOMPI);
    expect(split.fee).toBeGreaterThan(7_000_000n); // ≈ 0.08 KAS per ADR 0013
    expect(split.fee).toBeLessThan(9_000_000n);
    expect(split.mass).toBeLessThanOrEqual(100_000n);
  });

  it('keeps a surplus below 1 KAS in the lanes (ADR 0014)', () => {
    const split = wallet.buildSplit([deposit(DEPOSIT_SOMPI + 50_000_000n)], other, RATE);
    expect(split.refund).toBe(0n);
    expect(sumAmounts(split.lanes) + split.fee).toBe(DEPOSIT_SOMPI + 50_000_000n);
  });

  it('refunds a surplus of 1 KAS or more in the same transaction', () => {
    for (const extra of [SOMPI_PER_KAS, 5n * SOMPI_PER_KAS, 990n * SOMPI_PER_KAS]) {
      const split = wallet.buildSplit([deposit(DEPOSIT_SOMPI + extra)], other, RATE);
      expect(split.refund).toBe(extra);
      expect(sumAmounts(split.lanes) + split.fee).toBe(DEPOSIT_SOMPI);
      expect(split.mass).toBeLessThanOrEqual(100_000n);
    }
  });

  it('nimmt mehrere Einzahlungs-UTXOs', () => {
    const split = wallet.buildSplit([deposit(4n * SOMPI_PER_KAS, 1), deposit(6n * SOMPI_PER_KAS, 2)], other, RATE);
    expect(split.lanes).toHaveLength(LANE_COUNT);
  });

  it('rejects an incomplete deposit', () => {
    expect(() => wallet.buildSplit([deposit(DEPOSIT_SOMPI - 1n)], other, RATE)).toThrow();
  });

  it('pays out all lanes in one transaction', () => {
    const lanes = Array.from({ length: 9 }, (_, i) => deposit(100_000_000n, i));
    const [payout, ...rest] = wallet.buildPayout(lanes, other, RATE);
    expect(rest).toHaveLength(0);
    expect(payout!.inputs).toBe(9);
    expect(payout!.amount + payout!.fee).toBe(9n * SOMPI_PER_KAS);
    expect(payout!.fee).toBeLessThan(2_000_000n); // ≈ 0.01 KAS
  });

  it('spreads very many UTXOs over several payouts', () => {
    const many = Array.from({ length: 120 }, (_, i) => deposit(30_000_000n, i));
    const payouts = wallet.buildPayout(many, other, RATE);
    expect(payouts.length).toBe(3);
    expect(payouts.reduce((s, p) => s + p.inputs, 0)).toBe(120);
  });

  it('gives up when the remainder is too small for a payout', () => {
    expect(wallet.buildPayout([deposit(5_000_000n)], other, RATE)).toEqual([]);
  });
});

describe('Return address (ADR 0004)', () => {
  it('accepts a valid testnet address', () => {
    expect(checkReturnAddress(`  ${other.toUpperCase()} `)).toEqual({ ok: true, address: other });
  });

  it('rejects mainnet, nonsense and the session wallet', () => {
    const mainnet = new kaspa.PrivateKey('33'.repeat(32)).toAddress('mainnet').toString();
    expect(checkReturnAddress(mainnet).ok).toBe(false);
    expect(checkReturnAddress('kaspatest:qqqq').ok).toBe(false);
    expect(checkReturnAddress('').ok).toBe(false);
    expect(checkReturnAddress(wallet.address, wallet.address).ok).toBe(false);
  });
});
