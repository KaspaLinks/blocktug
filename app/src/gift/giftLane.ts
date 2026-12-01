// Gift lanes (ADR 0040): the TypeScript side of covenant/gift_lane_v1.sil.
// A gift's lanes all sit at one P2SH address whose script commits to the gift's terms.
// The player key can only make pulls back into the lane (fee and floor limited) or give
// everything back to the sender; after the deadline anyone can return it, without a key.
import { FEE_REFERENCE_PAYLOAD, NETWORK, SPRINT_PULL_PAYLOAD } from '../config';
import { toHex } from '../lib/format';
import { kaspa } from '../kaspa/sdk';
import type { PrivateKey, Transaction } from '../../vendor/kaspa/kaspa.js';
import { LaneExhaustedError, type PullBuilder, type Utxo } from '../wallet/sessionWallet';
import { GIFT_LANE_V1_TAGS, GIFT_LANE_V1_TEMPLATE_PREFIX, GIFT_LANE_V1_TEMPLATE_SUFFIX } from './giftLaneArtifact';

/** Compute budget per spend, measured with the consensus engine (covenant/gift_lane_v1_tests.rs). */
export const GIFT_COMPUTE_BUDGET = { pull: 10, giveBack: 10, expire: 1 } as const;
/** Same length as a real Schnorr signature plus SIGHASH_ALL, for fee estimates. */
export const PLACEHOLDER_SIGNATURE = 'aa'.repeat(64) + '01';
/** About one lane of a 10 KAS gift; fee probes use it so the storage mass is realistic. */
const FEE_PROBE_SOMPI = 110_000_000n;

export type GiftSpend = keyof typeof GIFT_LANE_V1_TAGS;

export interface GiftTerms {
  /** x-only public key of the player key, 32 bytes hex */
  playerPublicKey: string;
  /** A pull must leave at least this much in the lane. */
  floor: bigint;
  maxPullFee: bigint;
  maxReturnFee: bigint;
  /** DAA score from which anyone may return the gift */
  deadline: bigint;
  /** Where the gift goes back to: version (2 bytes) and script, hex */
  senderScriptPublicKey: string;
}

function hexOf(value: string, bytes?: number): string {
  if (!/^(?:[0-9a-f]{2})+$/i.test(value) || (bytes !== undefined && value.length !== bytes * 2)) throw new Error('Invalid gift hex.');
  return value.toLowerCase();
}

/** 8 bytes little-endian; the script reads them with OpBin2Num, so the sign bit must stay free. */
export function u64le(value: bigint): string {
  if (value < 0n || value >= 1n << 55n) throw new Error('Gift amount out of range.');
  let out = '';
  for (let i = 0n; i < 8n; i++) out += Number((value >> (8n * i)) & 0xffn).toString(16).padStart(2, '0');
  return out;
}

function sha256(hex: string): string {
  return kaspa.sha256FromBinary(hex).toLowerCase();
}

/** Script public key of an address as the script sees it: version (2 bytes) and script. */
export function scriptPublicKeyOf(address: string): string {
  const spk = kaspa.payToAddressScript(address);
  try {
    return spk.version.toString(16).padStart(4, '0') + spk.script.toLowerCase();
  } finally {
    spk.free();
  }
}

function fields(t: GiftTerms): string[] {
  if (t.floor <= 0n || t.maxPullFee <= 0n || t.maxReturnFee <= 0n || t.deadline <= 0n) throw new Error('Invalid gift terms.');
  return [
    hexOf(t.playerPublicKey, 32),
    u64le(t.floor),
    u64le(t.maxPullFee),
    u64le(t.maxReturnFee),
    u64le(t.deadline),
    sha256(hexOf(t.senderScriptPublicKey)),
  ];
}

export function giftParamsHash(t: GiftTerms): string {
  return sha256(fields(t).join(''));
}

export function giftRedeemScript(t: GiftTerms): string {
  return GIFT_LANE_V1_TEMPLATE_PREFIX + '20' + giftParamsHash(t) + GIFT_LANE_V1_TEMPLATE_SUFFIX;
}

export interface GiftLaneScript {
  redeemScript: string;
  /** version + script, hex */
  scriptPublicKey: string;
  address: string;
}

export function giftLaneScript(t: GiftTerms): GiftLaneScript {
  const redeemScript = giftRedeemScript(t);
  const spk = kaspa.payToScriptHashScript(redeemScript);
  try {
    const address = kaspa.addressFromScriptPublicKey(spk, NETWORK);
    if (!address) throw new Error('Could not derive the gift address.');
    const result = { redeemScript, scriptPublicKey: spk.version.toString(16).padStart(4, '0') + spk.script.toLowerCase(), address: address.toString() };
    address.free();
    return result;
  } finally {
    spk.free();
  }
}

/** Witness in the compiler's ABI order: signature (if any), the six parameters, the sender script, the entry tag. */
export function giftWitness(spend: GiftSpend, t: GiftTerms, signature: string | null): string {
  const args: string[] = [];
  if (spend !== 'expire') {
    if (!signature) throw new Error('This gift spend needs a signature.');
    const sig = hexOf(signature, 65);
    if (!sig.endsWith('01')) throw new Error('Gift spends must use SIGHASH_ALL.');
    args.push(sig);
  }
  args.push(...fields(t));
  if (spend !== 'pull') args.push(hexOf(t.senderScriptPublicKey));
  const builder = new kaspa.ScriptBuilder();
  try {
    for (const arg of args) builder.addData(arg);
    builder.addData(GIFT_LANE_V1_TAGS[spend]);
    return builder.toString().toLowerCase();
  } finally {
    builder.free();
  }
}

/** Witness plus the redeem script. The script is longer than 255 bytes, so it goes in with OP_PUSHDATA2. */
export function giftSignatureScript(spend: GiftSpend, t: GiftTerms, signature: string | null): string {
  const redeem = giftRedeemScript(t);
  const bytes = redeem.length / 2;
  if (bytes <= 255 || bytes > 0xffff) throw new Error('Unexpected gift script size.');
  const size = (bytes & 0xff).toString(16).padStart(2, '0') + (bytes >> 8).toString(16).padStart(2, '0');
  return giftWitness(spend, t, signature) + '4d' + size + redeem;
}

interface SpendShape {
  spend: GiftSpend;
  terms: GiftTerms;
  lane: GiftLaneScript;
  utxo: Utxo;
  outputScriptPublicKey: string;
  outputValue: bigint;
  payloadHex: string;
  signature: string | null;
}

function spendTransaction(s: SpendShape): Transaction {
  const spk = (value: string) => ({ version: parseInt(value.slice(0, 4), 16), script: value.slice(4) });
  const tx = kaspa.Transaction.deserializeFromSafeJSON(
    JSON.stringify({
      version: 1,
      id: '00'.repeat(32),
      gas: '0',
      payload: s.payloadHex,
      subnetworkId: '00'.repeat(20),
      lockTime: s.spend === 'expire' ? s.terms.deadline.toString() : '0',
      inputs: [
        {
          transactionId: s.utxo.txId,
          index: s.utxo.index,
          computeBudget: GIFT_COMPUTE_BUDGET[s.spend],
          sigOpCount: 0,
          sequence: '0',
          signatureScript: giftSignatureScript(s.spend, s.terms, s.spend === 'expire' ? null : (s.signature ?? PLACEHOLDER_SIGNATURE)),
          utxo: {
            amount: s.utxo.amount.toString(),
            blockDaaScore: s.utxo.blockDaaScore.toString(),
            isCoinbase: false,
            scriptPublicKey: spk(s.lane.scriptPublicKey),
          },
        },
      ],
      outputs: [{ value: s.outputValue.toString(), scriptPublicKey: spk(s.outputScriptPublicKey) }],
    }),
  );
  tx.finalize();
  return tx;
}

const STORAGE_MASS_PARAMETER = 1_000_000_000_000n;
const MIN_RELAY_FEE_SOMPI = 100_000n;

interface SafeJson {
  payload?: string;
  inputs: { signatureScript: string; computeBudget: number; utxo: { amount: string; scriptPublicKey: string | { script: string } } }[];
  outputs: { value: string; scriptPublicKey: string | { script: string } }[];
}

function scriptBytes(spk: string | { script: string }): bigint {
  return BigInt(typeof spk === 'string' ? (spk.length - 4) / 2 : spk.script.length / 2);
}

/**
 * Mass of a version-1 spend, the way consensus counts it after Toccata (same formula as
 * Kaspa Links' keyless returns): size, output scripts and 100 grams per unit of compute
 * budget, against half the transient mass and the storage mass. The SDK's own mass
 * function does not count the compute budget yet.
 */
export function giftSpendMass(tx: Transaction): bigint {
  const j = JSON.parse(tx.serializeToSafeJSON()) as SafeJson;
  let size = 2n + 8n + 8n + 8n + 20n + 8n + 32n + 8n + BigInt((j.payload ?? '').length / 2);
  let computeBudget = 0n;
  for (const input of j.inputs) {
    size += 32n + 4n + 8n + BigInt(input.signatureScript.length / 2) + 8n + 2n;
    computeBudget += BigInt(input.computeBudget);
  }
  let outputScriptMass = 0n;
  for (const output of j.outputs) {
    size += 8n + 2n + 8n + scriptBytes(output.scriptPublicKey);
    outputScriptMass += (2n + scriptBytes(output.scriptPublicKey)) * 10n;
  }
  const computeMass = size + outputScriptMass + computeBudget * 100n;
  const transientHalf = (size * 4n + 1n) / 2n;
  const harmonic = (amounts: bigint[]) => amounts.reduce((sum, a) => sum + STORAGE_MASS_PARAMETER / a, 0n);
  const outs = harmonic(j.outputs.map((o) => BigInt(o.value)));
  const ins = harmonic(j.inputs.map((i) => BigInt(i.utxo.amount)));
  const storageMass = outs > ins ? outs - ins : 0n;
  const feeMass = computeMass > transientHalf ? computeMass : transientHalf;
  return feeMass > storageMass ? feeMass : storageMass;
}

/** Fee of a spend at a fee rate: mass × rate (at least 100 sompi per gram), at least the relay floor. */
export function giftSpendFee(tx: Transaction, feeRate: number): bigint {
  const byRate = BigInt(Math.ceil(Math.max(feeRate, 100) * Number(giftSpendMass(tx))));
  return byRate > MIN_RELAY_FEE_SOMPI ? byRate : MIN_RELAY_FEE_SOMPI;
}

/**
 * The player's side of a gift: builds pulls back into the lane and the give-back to the sender.
 * Implements the same `buildPull` contract as SessionWallet, so rounds do not care which one they use.
 */
export class GiftLaneWallet implements PullBuilder {
  readonly address: string;
  readonly lane: GiftLaneScript;

  constructor(
    private readonly key: PrivateKey,
    readonly terms: GiftTerms,
  ) {
    this.lane = giftLaneScript(terms);
    this.address = this.lane.address;
  }

  private sign(shape: Omit<SpendShape, 'signature'>): Transaction {
    const unsigned = spendTransaction({ ...shape, signature: null });
    const raw = kaspa.createInputSignature(unsigned, 0, this.key, kaspa.SighashType.All).toLowerCase();
    // The SDK returns the signature as a push (0x41, 64 bytes, sighash type); the witness takes the 65 bytes.
    const signature = raw.length === 132 && raw.startsWith('41') ? raw.slice(2) : raw;
    unsigned.free();
    return spendTransaction({ ...shape, signature });
  }

  /** Fee of a pull with the longest payload. Throws when the network fee is above what the gift allows. */
  pullFee(feeRate: number): bigint {
    // A lane-sized coin and an output just below it: the storage mass stays as tiny as in a real pull.
    const dummy: Utxo = { txId: '00'.repeat(32), index: 0, amount: FEE_PROBE_SOMPI, blockDaaScore: 0n };
    const tx = spendTransaction({ spend: 'pull', terms: this.terms, lane: this.lane, utxo: dummy, outputScriptPublicKey: this.lane.scriptPublicKey, outputValue: dummy.amount - 300_000n, payloadHex: toHex(FEE_REFERENCE_PAYLOAD), signature: null });
    const fee = giftSpendFee(tx, feeRate);
    tx.free();
    if (fee > this.terms.maxPullFee) throw new Error('The network fee is higher than this gift allows per pull.');
    return fee;
  }

  /** Fee of a give-back at a fee rate. */
  returnFee(feeRate: number): bigint {
    const dummy: Utxo = { txId: '00'.repeat(32), index: 0, amount: FEE_PROBE_SOMPI, blockDaaScore: 0n };
    const tx = spendTransaction({ spend: 'giveBack', terms: this.terms, lane: this.lane, utxo: dummy, outputScriptPublicKey: this.terms.senderScriptPublicKey, outputValue: dummy.amount - 300_000n, payloadHex: '', signature: null });
    const fee = giftSpendFee(tx, feeRate);
    tx.free();
    return fee;
  }

  buildPull(tip: Utxo, fee: bigint, payload: string = SPRINT_PULL_PAYLOAD): { tx: Transaction; next: Utxo } {
    const out = tip.amount - fee;
    if (out < this.terms.floor || fee > this.terms.maxPullFee) throw new LaneExhaustedError();
    if (payload.length > FEE_REFERENCE_PAYLOAD.length) throw new Error('Payload too long for the fee of a pull.');
    const tx = this.sign({ spend: 'pull', terms: this.terms, lane: this.lane, utxo: tip, outputScriptPublicKey: this.lane.scriptPublicKey, outputValue: out, payloadHex: toHex(payload) });
    return { tx, next: { txId: tx.id, index: 0, amount: out, blockDaaScore: 0n } };
  }

  /** Sends one lane coin back to the sender (signed path, works any time). */
  buildGiveBack(utxo: Utxo, feeRate: number): Transaction {
    const probe = spendTransaction({ spend: 'giveBack', terms: this.terms, lane: this.lane, utxo, outputScriptPublicKey: this.terms.senderScriptPublicKey, outputValue: utxo.amount - this.terms.maxReturnFee, payloadHex: '', signature: null });
    const fee = giftSpendFee(probe, feeRate);
    probe.free();
    if (fee > this.terms.maxReturnFee) throw new Error('The network fee is higher than this gift allows for the return.');
    return this.sign({ spend: 'giveBack', terms: this.terms, lane: this.lane, utxo, outputScriptPublicKey: this.terms.senderScriptPublicKey, outputValue: utxo.amount - fee, payloadHex: '' });
  }
}

/** Returns one lane coin to the sender after the deadline. Needs no key; anyone may broadcast it. */
export function buildGiftExpire(terms: GiftTerms, utxo: Utxo, feeRate: number): Transaction {
  const lane = giftLaneScript(terms);
  const probe = spendTransaction({ spend: 'expire', terms, lane, utxo, outputScriptPublicKey: terms.senderScriptPublicKey, outputValue: utxo.amount - terms.maxReturnFee, payloadHex: '', signature: null });
  const fee = giftSpendFee(probe, feeRate);
  probe.free();
  if (fee > terms.maxReturnFee) throw new Error('The network fee is higher than this gift allows for the return.');
  return spendTransaction({ spend: 'expire', terms, lane, utxo, outputScriptPublicKey: terms.senderScriptPublicKey, outputValue: utxo.amount - fee, payloadHex: '', signature: null });
}

/** x-only public key of a private key, hex. */
export function xOnlyPublicKey(key: PrivateKey): string {
  const pub = key.toPublicKey();
  const x = pub.toXOnlyPublicKey();
  try {
    return x.toString().toLowerCase();
  } finally {
    x.free();
    pub.free();
  }
}
