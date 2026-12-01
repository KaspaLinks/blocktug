// Dev server only (http://localhost:3400/?demo): a simulated chain for demo sessions
// without a network and without real money. The transactions are really built and signed; only node and miner are
// simulated. The demo does not check signatures; the spike has shown that against real nodes.
//
// What is simulated is what matters for the feel of the game and for the lanes:
// - Blocks arrive every 1000/bps ms on average, randomly distributed as in real block production.
// - An accepted pull only shows up in block templates after a short delay.
// - A child can land in the block after its parent at the earliest (ADR 0013).
// - The node rejects double-spent outputs, unknown parents and fees that are too low.
import { MIN_FEERATE, NETWORK } from '../config';
import { kaspa } from '../kaspa/sdk';
import { sleep } from '../lib/format';
import { waitForState, type BlockNotice, type Chain, type ConnectionState, type UtxoNotice } from '../chain/chainWatcher';
import { Game } from '../game/game';
import type { ScriptPublicKey, Transaction } from '../../vendor/kaspa/kaspa.js';
import type { Utxo } from '../wallet/sessionWallet';
import { deleteStoredSession, listStoredSessions } from '../wallet/keyStore';

export interface DemoOptions {
  /** Blocks per second, Kaspa: 10 */
  bps: number;
  /** Share of pulls the node rejects at random (0 to 1) */
  rejectRate: number;
  /** Response time of `submit` in ms (from, to) */
  submitMs: readonly [number, number];
  /** Time from acceptance to the block template in ms (from, to) */
  propagationMs: readonly [number, number];
  /** Starting DAA score */
  startDaa: bigint;
}

export const DEFAULT_DEMO: DemoOptions = {
  bps: 10,
  rejectRate: 0,
  submitMs: [40, 140],
  propagationMs: [30, 350],
  startDaa: 600_000_000n,
};

interface Coin extends Utxo {
  address: string;
}

interface Pending {
  id: string;
  inputs: string[];
  outputs: Coin[];
  readyAt: number;
}

type Listener<T> = (value: T) => void;

const key = (txId: string, index: number) => `${txId}:${index}`;
const between = ([lo, hi]: readonly [number, number]) => lo + Math.random() * (hi - lo);

function randomHash(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join('');
}

export class DemoChain implements Chain {
  state: ConnectionState = 'connecting';
  daa = 0n;
  synced = true;
  /** Included transactions in total, for checking in the console */
  included = 0;
  rejected = 0;
  private readonly opts: DemoOptions;
  /** Confirmed outputs (UTXO set) */
  private readonly coins = new Map<string, Coin>();
  /** Outputs of transactions in the mempool */
  private readonly mempoolCoins = new Map<string, Coin>();
  /** Outputs spent by mempool transactions */
  private readonly spent = new Set<string>();
  private mempool: Pending[] = [];
  private readonly watched = new Set<string>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pausedUntil = 0;
  private readonly daaSamples: [number, bigint][] = [];
  private readonly blockTimes: number[] = [];
  private readonly l = {
    block: new Set<Listener<BlockNotice>>(),
    daa: new Set<Listener<bigint>>(),
    utxos: new Set<Listener<UtxoNotice>>(),
    state: new Set<Listener<ConnectionState>>(),
  };

  constructor(options: Partial<DemoOptions> = {}) {
    this.opts = { ...DEFAULT_DEMO, ...options };
  }

  on(event: 'block', cb: Listener<BlockNotice>): () => void;
  on(event: 'daa', cb: Listener<bigint>): () => void;
  on(event: 'utxos', cb: Listener<UtxoNotice>): () => void;
  on(event: 'state', cb: Listener<ConnectionState>): () => void;
  on(event: keyof DemoChain['l'], cb: Listener<never>): () => void {
    const set = this.l[event] as Set<Listener<never>>;
    set.add(cb);
    return () => set.delete(cb);
  }

  private emit<T>(set: Set<Listener<T>>, value: T): void {
    for (const cb of set) {
      try {
        cb(value);
      } catch (err) {
        console.error('[blocktug] Listener-Fehler', err);
      }
    }
  }

  start(): void {
    if (this.timer) return;
    this.daa = this.opts.startDaa;
    this.state = 'connected';
    this.emit(this.l.state, this.state);
    this.scheduleBlock();
  }

  /** Pauses block production, e.g. to test a round's interruption detection. */
  pause(ms: number): void {
    this.pausedUntil = performance.now() + ms;
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.state = 'disconnected';
    this.emit(this.l.state, this.state);
  }

  waitForConnection(timeoutMs = 30_000): Promise<boolean> {
    return waitForState(this, timeoutMs);
  }

  async watch(address: string): Promise<void> {
    this.watched.add(address);
  }

  async unwatch(address: string): Promise<void> {
    this.watched.delete(address);
  }

  async getUtxos(address: string): Promise<Utxo[]> {
    const out: Utxo[] = [];
    for (const c of this.coins.values()) {
      if (c.address === address) out.push({ txId: c.txId, index: c.index, amount: c.amount, blockDaaScore: c.blockDaaScore });
    }
    return out;
  }

  async feeRate(): Promise<number> {
    return MIN_FEERATE;
  }

  /** Play money from outside, lands in the next block. */
  fund(address: string, sompi: bigint): void {
    const id = randomHash();
    const coin: Coin = { txId: id, index: 0, amount: sompi, blockDaaScore: 0n, address };
    this.mempoolCoins.set(key(id, 0), coin);
    this.mempool.push({ id, inputs: [], outputs: [coin], readyAt: performance.now() + 300 });
  }

  async submit(tx: Transaction): Promise<string> {
    await sleep(between(this.opts.submitMs));
    if (this.state !== 'connected') throw new Error('No connection to the Kaspa network.');
    const id = tx.id;
    const inputs = tx.inputs.map((i) => {
      const o = i.previousOutpoint;
      return key(o.transactionId, o.index);
    });
    let inSum = 0n;
    for (const k of inputs) {
      if (this.spent.has(k)) return this.reject(`output ${k} is already spent`);
      const coin = this.coins.get(k) ?? this.mempoolCoins.get(k);
      if (!coin) return this.reject(`orphan: output ${k} is unknown`);
      inSum += coin.amount;
    }
    const outputs: Coin[] = tx.outputs.map((o, index) => ({
      txId: id,
      index,
      amount: o.value,
      blockDaaScore: 0n,
      address: this.addressOf(o.scriptPublicKey),
    }));
    const outSum = outputs.reduce((s, o) => s + o.amount, 0n);
    if (outSum > inSum) return this.reject('outputs exceed inputs');
    const mass = tx.storageMass;
    if (mass > 100_000n) return this.reject(`mass ${mass} above 100,000 grams`);
    if (inSum - outSum < mass * BigInt(MIN_FEERATE)) return this.reject('fee below the minimum feerate');
    if (inputs.length && Math.random() < this.opts.rejectRate) return this.reject('randomly rejected (demo)');
    for (const k of inputs) this.spent.add(k);
    for (const o of outputs) this.mempoolCoins.set(key(o.txId, o.index), o);
    this.mempool.push({ id, inputs, outputs, readyAt: performance.now() + between(this.opts.propagationMs) });
    return id;
  }

  private reject(reason: string): never {
    this.rejected++;
    throw new Error(`Demo node rejects: ${reason}`);
  }

  private addressOf(spk: ScriptPublicKey): string {
    try {
      return kaspa.addressFromScriptPublicKey(spk, NETWORK)?.toString() ?? '';
    } catch {
      return '';
    }
  }

  private scheduleBlock(): void {
    const mean = 1000 / this.opts.bps;
    // exponentially distributed gaps, capped so the demo does not seem to hang
    const delay = Math.min(-Math.log(1 - Math.random()) * mean, mean * 5);
    this.timer = setTimeout(() => {
      if (performance.now() >= this.pausedUntil) this.mineBlock();
      this.scheduleBlock();
    }, delay);
  }

  private mineBlock(): void {
    const now = performance.now();
    // Only transactions whose inputs were confirmed before this block:
    // that way a child lands in the block after its parent at the earliest.
    const included = this.mempool.filter((p) => p.readyAt <= now && p.inputs.every((k) => this.coins.has(k)));
    this.daa += 1n;
    const daaScore = this.daa;
    const added: Utxo[] = [];
    const removedTxIds: string[] = [];
    for (const p of included) {
      for (const k of p.inputs) {
        const coin = this.coins.get(k);
        if (coin && this.watched.has(coin.address)) removedTxIds.push(coin.txId);
        this.coins.delete(k);
        this.spent.delete(k);
      }
      for (const o of p.outputs) {
        const k = key(o.txId, o.index);
        this.mempoolCoins.delete(k);
        const coin = { ...o, blockDaaScore: daaScore };
        this.coins.set(k, coin);
        if (this.watched.has(coin.address)) added.push({ txId: coin.txId, index: coin.index, amount: coin.amount, blockDaaScore: daaScore });
      }
    }
    if (included.length) {
      const done = new Set(included);
      this.mempool = this.mempool.filter((p) => !done.has(p));
      this.included += included.length;
    }
    this.blockTimes.push(now);
    while (this.blockTimes.length && now - (this.blockTimes[0] ?? now) > 10_000) this.blockTimes.shift();
    this.daaSamples.push([now, daaScore]);
    while (this.daaSamples.length > 2 && now - (this.daaSamples[0]?.[0] ?? now) > 15_000) this.daaSamples.shift();
    this.emit(this.l.block, { daaScore, hash: randomHash(), txIds: included.map((p) => p.id), receivedAt: now });
    if (added.length || removedTxIds.length) this.emit(this.l.utxos, { added, removedTxIds });
    this.emit(this.l.daa, daaScore);
  }

  daaPerSecond(): number {
    const first = this.daaSamples[0];
    const last = this.daaSamples[this.daaSamples.length - 1];
    if (!first || !last || last[0] - first[0] < 2000) return this.opts.bps;
    const rate = Number(last[1] - first[1]) / ((last[0] - first[0]) / 1000);
    return rate > 0.5 ? rate : this.opts.bps;
  }

  blocksPerSecond(): number | null {
    const first = this.blockTimes[0];
    const last = this.blockTimes[this.blockTimes.length - 1];
    if (first === undefined || last === undefined || last - first < 2000) return null;
    return (this.blockTimes.length - 1) / ((last - first) / 1000);
  }
}

function num(value: string | null, fallback: number, min: number, max: number): number {
  const n = value === null ? NaN : Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

/**
 * Demo session from the URL parameters, e.g. `?demo&bps=6&reject=0.05&extra=2`.
 * `extra` deposits that many KAS more, to see the surplus (ADR 0014).
 */
/**
 * The simulated chain starts empty on every page load, so stored demo sessions can never hold play
 * money again. Without this a reload would resume a demo session with a balance of 0.
 */
export async function clearDemoSessions(): Promise<void> {
  try {
    for (const s of await listStoredSessions('demo')) await deleteStoredSession(s.id);
  } catch {
    // no storage: nothing to clear
  }
}

export function createDemoGame(params: URLSearchParams): { game: Game; chain: DemoChain } {
  const chain = new DemoChain({
    bps: num(params.get('bps'), DEFAULT_DEMO.bps, 1, 50),
    rejectRate: num(params.get('reject'), 0, 0, 1),
  });
  const extra = BigInt(Math.round(num(params.get('extra'), 0, 0, 100) * 1e8));
  const game = new Game({ chain, storageNetwork: 'demo', fund: (address, sompi) => chain.fund(address, sompi + extra) });
  return { game, chain };
}
