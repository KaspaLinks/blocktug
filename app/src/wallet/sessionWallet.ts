// Session wallet: a throwaway key that lives only in the browser (glossary).
// Builds and signs pulls, the split transaction (lanes) and the payout.
import {
  DEPOSIT_SOMPI,
  LANE_COUNT,
  MIN_FEERATE,
  MIN_LANE_SOMPI,
  NETWORK,
  REFUND_MIN_SOMPI,
  FEE_REFERENCE_PAYLOAD,
  SPRINT_PULL_PAYLOAD,
} from '../config';
import { kaspa } from '../kaspa/sdk';
import { toHex } from '../lib/format';
import type { IPaymentOutput, IUtxoEntry, PrivateKey, ScriptPublicKey, Transaction } from '../../vendor/kaspa/kaspa.js';

/** An output of the session wallet. `blockDaaScore` is 0 for outputs not accepted yet. */
export interface Utxo {
  txId: string;
  index: number;
  amount: bigint;
  blockDaaScore: bigint;
}

export interface SplitResult {
  tx: Transaction;
  lanes: Utxo[];
  /** Amount that goes back to the return address in the same transaction (ADR 0014). */
  refund: bigint;
  fee: bigint;
  mass: bigint;
}

export interface PayoutTx {
  tx: Transaction;
  amount: bigint;
  fee: bigint;
  inputs: number;
}

export class LaneExhaustedError extends Error {
  constructor() {
    super('The lane is used up.');
  }
}

const PULL_PAYLOAD_HEX = toHex(SPRINT_PULL_PAYLOAD);
const FEE_PAYLOAD_HEX = toHex(FEE_REFERENCE_PAYLOAD);
/** Amount for estimating a pull's fee. */
const SOMPI_FOR_ESTIMATE = 100_000_000n;
/** At most this many inputs per payout, so the mass stays safely below 100,000 grams (spike: 40 inputs ≈ 48,000 g). */
const MAX_PAYOUT_INPUTS = 50;

export function sumAmounts(utxos: readonly Utxo[]): bigint {
  return utxos.reduce((sum, u) => sum + u.amount, 0n);
}

/** Creates a new private key (32 bytes, hex) from the browser's random number generator. */
export function generatePrivateKeyHex(): string {
  for (;;) {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    try {
      new kaspa.PrivateKey(hex).free();
      return hex;
    } catch {
      // extremely rare: the value lies outside the curve order, roll again
    }
  }
}

/** What a round needs from a wallet: the session wallet, or a gift's lane wallet (ADR 0040). */
export interface PullBuilder {
  buildPull(tip: Utxo, fee: bigint, payload?: string): { tx: Transaction; next: Utxo };
}

export class SessionWallet implements PullBuilder {
  readonly address: string;
  private readonly key: PrivateKey;
  private readonly script: ScriptPublicKey;

  constructor(privateKeyHex: string) {
    this.key = new kaspa.PrivateKey(privateKeyHex);
    this.address = this.key.toAddress(NETWORK).toString();
    this.script = kaspa.payToAddressScript(this.address);
  }

  private entry(u: Utxo): IUtxoEntry {
    return {
      address: this.address,
      outpoint: { transactionId: u.txId, index: u.index },
      amount: u.amount,
      scriptPublicKey: this.script,
      blockDaaScore: u.blockDaaScore,
      isCoinbase: false,
    };
  }

  /** Fee: the SDK's minimum fee or fee rate × mass, whichever is higher. `null` if the transaction is too heavy. */
  private feeFor(tx: Transaction, feeRate: number): { fee: bigint; mass: bigint } | null {
    const mass = kaspa.calculateTransactionMass(NETWORK, tx, 1);
    if (mass > kaspa.maximumStandardTransactionMass()) return null;
    const minFee = kaspa.calculateTransactionFee(NETWORK, tx, 1);
    if (minFee === undefined) return null;
    const byRate = BigInt(Math.ceil(Math.max(feeRate, MIN_FEERATE) * Number(mass)));
    return { fee: byRate > minFee ? byRate : minFee, mass };
  }

  private sign(tx: Transaction): Transaction {
    kaspa.updateTransactionMass(NETWORK, tx, 1);
    kaspa.signTransaction(tx, [this.key], false);
    return tx;
  }

  /** Fee of a pull (1 input, 1 output, payload). Practically independent of the amount. */
  pullFee(feeRate: number): bigint {
    const dummy: Utxo = { txId: '0'.repeat(64), index: 0, amount: SOMPI_FOR_ESTIMATE, blockDaaScore: 0n };
    const tx = kaspa.createTransaction([this.entry(dummy)], [{ address: this.address, amount: SOMPI_FOR_ESTIMATE - 200_000n }], 0n, FEE_PAYLOAD_HEX, 1);
    const result = this.feeFor(tx, feeRate);
    if (!result) throw new Error('Could not calculate the fee for a pull.');
    return result.fee;
  }

  /**
   * A pull: self-transfer of the lane output minus the fee. The payload must not be longer than FEE_REFERENCE_PAYLOAD,
   * or the fee from `pullFee` is not enough.
   */
  buildPull(tip: Utxo, fee: bigint, payload: string = SPRINT_PULL_PAYLOAD): { tx: Transaction; next: Utxo } {
    const out = tip.amount - fee;
    if (out < MIN_LANE_SOMPI) throw new LaneExhaustedError();
    if (payload.length > FEE_REFERENCE_PAYLOAD.length) throw new Error('Payload too long for the fee of a pull.');
    const payloadHex = payload === SPRINT_PULL_PAYLOAD ? PULL_PAYLOAD_HEX : toHex(payload);
    const tx = this.sign(kaspa.createTransaction([this.entry(tip)], [{ address: this.address, amount: out }], 0n, payloadHex, 1));
    return { tx, next: { txId: tx.id, index: 0, amount: out, blockDaaScore: 0n } };
  }

  /**
   * ADR 0013/0014: splits the deposit into 9 equal lanes.
   * A surplus of 1 KAS or more goes to the return address as an extra output.
   * The storage mass depends on the output amounts, which is why the fee is iterated.
   */
  buildSplit(inputs: readonly Utxo[], returnAddress: string, feeRate: number, laneAddress: string = this.address): SplitResult {
    const total = sumAmounts(inputs);
    if (total < DEPOSIT_SOMPI) throw new Error('The deposit is not complete yet.');
    const excess = total - DEPOSIT_SOMPI;
    const refund = excess >= REFUND_MIN_SOMPI ? excess : 0n;
    const laneBudget = total - refund;
    const entries = inputs.map((u) => this.entry(u));
    const n = BigInt(LANE_COUNT);
    let fee = 0n;
    let each = 0n;
    let tx: Transaction | null = null;
    let mass = 0n;
    let converged = false;
    for (let i = 0; i < 8 && !converged; i++) {
      each = (laneBudget - fee) / n;
      const outputs: IPaymentOutput[] = Array.from({ length: LANE_COUNT }, () => ({ address: laneAddress, amount: each }));
      if (refund > 0n) outputs.push({ address: returnAddress, amount: refund });
      tx = kaspa.createTransaction(entries, outputs, 0n, '', 1);
      const need = this.feeFor(tx, feeRate);
      if (!need) throw new Error('The split transaction would be too heavy.');
      mass = need.mass;
      const actualFee = laneBudget - each * n;
      if (need.fee <= actualFee) converged = true;
      else fee = need.fee + need.fee / 100n;
    }
    if (!tx || !converged) throw new Error('Split failed: the fee did not settle.');
    if (each < MIN_LANE_SOMPI) throw new Error('The lanes would be too small.');
    this.sign(tx);
    const lanes = Array.from({ length: LANE_COUNT }, (_, index) => ({ txId: tx.id, index, amount: each, blockDaaScore: 0n }));
    return { tx, lanes, refund, fee: laneBudget - each * n, mass };
  }

  /**
   * ADR 0004: payout of the entire balance to the return address.
   * With many UTXOs, several transactions (mass limit). Returns `[]` if nothing can be paid out.
   */
  buildPayout(utxos: readonly Utxo[], returnAddress: string, feeRate: number): PayoutTx[] {
    const sorted = [...utxos].sort((a, b) => (b.amount > a.amount ? 1 : b.amount < a.amount ? -1 : 0));
    const result: PayoutTx[] = [];
    for (let start = 0; start < sorted.length; start += MAX_PAYOUT_INPUTS) {
      const batch = sorted.slice(start, start + MAX_PAYOUT_INPUTS);
      const built = this.buildSinglePayout(batch, returnAddress, feeRate);
      if (built) result.push(built);
    }
    return result;
  }

  private buildSinglePayout(batch: readonly Utxo[], returnAddress: string, feeRate: number): PayoutTx | null {
    const total = sumAmounts(batch);
    const entries = batch.map((u) => this.entry(u));
    let fee = 0n;
    for (let i = 0; i < 8; i++) {
      const amount = total - fee;
      if (amount <= 0n) return null;
      const tx = kaspa.createTransaction(entries, [{ address: returnAddress, amount }], 0n, '', 1);
      const need = this.feeFor(tx, feeRate);
      if (!need) return null; // output so small that the storage mass exceeds the limit
      if (need.fee <= fee) return { tx: this.sign(tx), amount, fee, inputs: batch.length };
      fee = need.fee;
    }
    return null;
  }
}

