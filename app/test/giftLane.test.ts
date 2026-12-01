// The app's gift lane builder must produce exactly the bytes the consensus engine tested
// (covenant/gift_lane_v1_vectors.json comes from covenant/gift_lane_v1_tests.rs).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { IS_MAINNET } from '../src/config';
import {
  GiftLaneWallet,
  PLACEHOLDER_SIGNATURE,
  buildGiftExpire,
  giftParamsHash,
  giftRedeemScript,
  giftSignatureScript,
  giftWitness,
  scriptPublicKeyOf,
  xOnlyPublicKey,
  type GiftTerms,
} from '../src/gift/giftLane';
import { kaspa } from '../src/kaspa/sdk';
import { LaneExhaustedError, SessionWallet, generatePrivateKeyHex, type Utxo } from '../src/wallet/sessionWallet';
import { loadSdkForTests } from './sdk';

const vectors = JSON.parse(readFileSync(fileURLToPath(new URL('../../covenant/gift_lane_v1_vectors.json', import.meta.url)), 'utf8'));

const terms: GiftTerms = {
  playerPublicKey: vectors.playerPublicKey,
  floor: BigInt(vectors.floor),
  maxPullFee: BigInt(vectors.maxPullFee),
  maxReturnFee: BigInt(vectors.maxReturnFee),
  deadline: BigInt(vectors.deadline),
  senderScriptPublicKey: vectors.senderScriptPublicKey,
};

beforeAll(() => loadSdkForTests());

describe('gift lane script', () => {
  it('commits to the same parameters and redeem script as the engine tests', () => {
    expect(giftParamsHash(terms)).toBe(vectors.paramsHash);
    expect(giftRedeemScript(terms)).toBe(vectors.redeemScriptHex);
  });

  it('encodes every witness and signature script exactly like the compiler ABI', () => {
    for (const spend of ['pull', 'giveBack', 'expire'] as const) {
      const sig = spend === 'expire' ? null : vectors.placeholderSignature;
      expect(giftWitness(spend, terms, sig)).toBe(vectors.modes[spend].witnessHex);
      expect(giftSignatureScript(spend, terms, sig)).toBe(vectors.modes[spend].signatureScriptHex);
    }
  });

  it('derives the same x-only player key from the engine test key', () => {
    const key = new kaspa.PrivateKey('21'.repeat(32));
    expect(xOnlyPublicKey(key)).toBe(vectors.playerPublicKey);
    key.free();
  });
});

describe('gift lane transactions', () => {
  const player = new Map<string, unknown>();
  function wallet(): { w: GiftLaneWallet; t: GiftTerms } {
    const hex = generatePrivateKeyHex();
    const key = new kaspa.PrivateKey(hex);
    const sender = new SessionWallet(generatePrivateKeyHex()).address;
    const t: GiftTerms = { ...terms, playerPublicKey: xOnlyPublicKey(key), senderScriptPublicKey: scriptPublicKeyOf(sender) };
    player.set(hex, key);
    return { w: new GiftLaneWallet(key, t), t };
  }
  const coin = (amount: bigint): Utxo => ({ txId: '11'.repeat(32), index: 0, amount, blockDaaScore: 1n });

  it('prices a pull at about 2,250 grams and keeps it under the gift maximum', () => {
    const { w } = wallet();
    const fee = w.pullFee(100);
    expect(fee).toBeGreaterThan(200_000n);
    expect(fee).toBeLessThan(260_000n);
  });

  it('builds a signed pull back into the same lane and refuses to go below the floor', () => {
    const { w, t } = wallet();
    const fee = w.pullFee(100);
    const payload = 'kasgames:shot:24' + (IS_MAINNET ? ':' + '42'.repeat(16) : '');
    const { tx, next } = w.buildPull(coin(110_000_000n), fee, payload);
    expect(tx.id).toMatch(/^[0-9a-f]{64}$/);
    expect(next.amount).toBe(110_000_000n - fee);
    const json = JSON.parse(tx.serializeToSafeJSON());
    expect(json.version).toBe(1);
    expect(json.inputs[0].computeBudget).toBe(10);
    expect(json.outputs[0].scriptPublicKey).toBe(w.lane.scriptPublicKey);
    expect(json.inputs[0].signatureScript).not.toContain(PLACEHOLDER_SIGNATURE);
    expect(() => w.buildPull(coin(t.floor + fee - 1n), fee)).toThrow(LaneExhaustedError);
    expect(JSON.parse(tx.serializeToSafeJSON()).payload).toBe(Buffer.from(payload).toString('hex'));
  });

  it('gives a lane back to the sender, and anyone can return it after the deadline', () => {
    const { w, t } = wallet();
    const back = JSON.parse(w.buildGiveBack(coin(105_000_000n), 100).serializeToSafeJSON());
    expect(back.outputs[0].scriptPublicKey).toBe(t.senderScriptPublicKey);
    expect(back.lockTime).toBe('0');
    const expire = JSON.parse(buildGiftExpire(t, coin(105_000_000n), 100).serializeToSafeJSON());
    expect(expire.lockTime).toBe(t.deadline.toString());
    expect(expire.inputs[0].computeBudget).toBe(1);
    expect(expire.outputs[0].scriptPublicKey).toBe(t.senderScriptPublicKey);
    expect(BigInt(expire.outputs[0].value)).toBeGreaterThan(105_000_000n - t.maxReturnFee);
  });
});

describe('signed gift transactions for the engine', () => {
  // Writes a pull and a give-back signed by the app, for covenant/gift_lane_v1_tests.rs to verify
  // with the consensus engine: GIFT_WRITE_SIGNED=1 npx vitest run test/giftLane.test.ts
  it.runIf(process.env.GIFT_WRITE_SIGNED === '1')('exports signed spends', async () => {
    const { writeFileSync } = await import('node:fs');
    const key = new kaspa.PrivateKey('21'.repeat(32));
    const w = new GiftLaneWallet(key, terms);
    const utxo: Utxo = { txId: '07'.repeat(32), index: 0, amount: 110_000_000n, blockDaaScore: 0n };
    const fee = w.pullFee(100);
    const pull = JSON.parse(w.buildPull(utxo, fee, 'kasgames:tug').tx.serializeToSafeJSON());
    const back = JSON.parse(w.buildGiveBack(utxo, 100).serializeToSafeJSON());
    const pick = (j: { version: number; payload: string; lockTime: string; inputs: { signatureScript: string; computeBudget: number }[]; outputs: { value: string; scriptPublicKey: string }[] }) => ({
      version: j.version,
      payloadHex: j.payload,
      lockTime: j.lockTime,
      signatureScriptHex: j.inputs[0]!.signatureScript,
      computeBudget: j.inputs[0]!.computeBudget,
      outputValue: j.outputs[0]!.value,
      outputScriptPublicKey: j.outputs[0]!.scriptPublicKey,
    });
    writeFileSync(fileURLToPath(new URL('../../covenant/gift_lane_v1_signed.json', import.meta.url)), JSON.stringify({ inputAmount: '110000000', pull: pick(pull), giveBack: pick(back) }, null, 2));
  });
});
