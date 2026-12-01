// Connection to a public Kaspa node through the SDK's resolver (ADR 0007).
// Delivers the DAA score, block notifications (pulls "in a block", ADR 0002) and UTXO changes.
// ADR 0026: transactions also go to up to two more nodes (sending only, no subscriptions).
import { BACKUP_NODES, MIN_FEERATE, NETWORK } from '../config';
import { kaspa } from '../kaspa/sdk';
import { errorText } from '../lib/format';
import { Broadcaster, withTimeout, type BroadcastNode } from './broadcast';
import { nodeCandidates, rememberNode } from './knownNodes';
import type { Resolver, RpcClient, RpcEvent, RpcUtxoEntry, Transaction } from '../../vendor/kaspa/kaspa.js';
import type { Utxo } from '../wallet/sessionWallet';

export type ConnectionState = 'connecting' | 'connected' | 'disconnected';

export interface BlockNotice {
  daaScore: bigint;
  /** Block hash, if the node sends it along (for the link into the explorer) */
  hash?: string;
  txIds: string[];
  receivedAt: number;
}

export interface UtxoNotice {
  added: Utxo[];
  removedTxIds: string[];
}

type Listener<T> = (value: T) => void;
type ListenerValue<K extends keyof Listeners> = Listeners[K] extends Set<Listener<infer T>> ? T : never;
type ServerInfo = Awaited<ReturnType<RpcClient['getServerInfo']>>;

const PRIMARY_READY_TIMEOUT_MS = 9000;
const SUBSCRIPTION_TIMEOUT_MS = 5000;
const BALANCE_READ_TIMEOUT_MS = 4000;
const FEE_ESTIMATE_TIMEOUT_MS = 3000;

interface Listeners {
  block: Set<Listener<BlockNotice>>;
  daa: Set<Listener<bigint>>;
  utxos: Set<Listener<UtxoNotice>>;
  state: Set<Listener<ConnectionState>>;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

function toBigInt(v: unknown): bigint {
  if (typeof v === 'bigint') return v;
  if (typeof v === 'number' || typeof v === 'string') {
    try {
      return BigInt(v);
    } catch {
      return 0n;
    }
  }
  return 0n;
}

function toUtxo(e: RpcUtxoEntry | Record<string, unknown>): Utxo | null {
  const outpoint = (e as RpcUtxoEntry).outpoint;
  if (!isRecord(outpoint) || typeof outpoint.transactionId !== 'string') return null;
  return {
    txId: outpoint.transactionId,
    index: Number(outpoint.index ?? 0),
    amount: toBigInt((e as RpcUtxoEntry).amount),
    blockDaaScore: toBigInt((e as RpcUtxoEntry).blockDaaScore),
  };
}

export class ChainWatcher {
  state: ConnectionState = 'connecting';
  daa = 0n;
  nodeUrl = '';
  serverVersion = '';
  synced = true;
  lastError = '';
  private rpc: RpcClient | null = null;
  /** Extra nodes for sending only, by URL (ADR 0026) */
  private readonly backups = new Map<string, RpcClient>();
  private fillingBackups = false;
  /** When a new DAA score last arrived; if it stops, the node is hanging (ADR 0030) */
  private lastDaaAt = 0;
  private disconnectedAt = 0;
  private connectingPrimary = false;
  private started = false;
  /** When the resolver last failed; for one minute after that, go straight to known nodes */
  private resolverFailedAt = -Infinity;
  private watchdog: ReturnType<typeof setInterval> | null = null;
  private readonly broadcaster = new Broadcaster();
  private readonly watched = new Set<string>();
  private readonly listeners: Listeners = { block: new Set(), daa: new Set(), utxos: new Set(), state: new Set() };
  /** [performance.now(), DAA score] of the last few seconds, for converting DAA → seconds. */
  private daaSamples: [number, bigint][] = [];
  private blockTimes: number[] = [];

  on(event: 'block', cb: Listener<BlockNotice>): () => void;
  on(event: 'daa', cb: Listener<bigint>): () => void;
  on(event: 'utxos', cb: Listener<UtxoNotice>): () => void;
  on(event: 'state', cb: Listener<ConnectionState>): () => void;
  on(event: keyof Listeners, cb: Listener<never>): () => void {
    const set = this.listeners[event] as Set<Listener<never>>;
    set.add(cb);
    return () => set.delete(cb);
  }

  private emit<K extends keyof Listeners>(event: K, value: ListenerValue<K>): void {
    for (const cb of this.listeners[event] as Set<Listener<ListenerValue<K>>>) {
      try {
        cb(value);
      } catch (err) {
        console.error('[blocktug] Listener-Fehler', err);
      }
    }
  }

  private setState(state: ConnectionState): void {
    if (this.state === state) return;
    this.state = state;
    // Since when not connected (also while connecting), so the watchdog gives a fresh attempt time
    if (state !== 'connected') this.disconnectedAt = performance.now();
    this.emit('state', state);
  }

  /**
   * ADR 0030: watchdog for the main node. On phones the connection drops (dead spot, Safari in the background),
   * or a node stops delivering. Then reconnect through the resolver and known nodes (ADR 0033).
   */
  private startWatchdog(): void {
    if (this.watchdog) return;
    this.watchdog = setInterval(() => this.checkHealth(), 2000);
    const wake = () => {
      if (document.visibilityState === 'visible') this.checkHealth(true);
    };
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('online', () => this.checkHealth(true));
    window.addEventListener('pageshow', wake);
  }

  private checkHealth(woke = false): void {
    if (this.connectingPrimary) return;
    const now = performance.now();
    // No new DAA score for 8 s means the node is stuck (at 10 blocks per second they arrive constantly otherwise)
    const stale = this.state === 'connected' && this.lastDaaAt > 0 && now - this.lastDaaAt > (woke ? 3000 : 8000);
    const down = this.state !== 'connected' && now - this.disconnectedAt > (woke ? 0 : 4000);
    if (stale || down) void this.connectPrimary(stale ? 'stale' : 'down');
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    this.startWatchdog();
    void this.connectPrimary('start');
  }

  /** Only handle a client's events while it is the main node. */
  private attach(rpc: RpcClient): void {
    const mine = () => rpc === this.rpc;
    rpc.addEventListener('disconnect', () => {
      if (mine()) this.setState('disconnected');
    });
    rpc.addEventListener('virtual-daa-score-changed', (e) => mine() && this.onDaa(e));
    rpc.addEventListener('block-added', (e) => mine() && this.onBlock(e));
    rpc.addEventListener('utxos-changed', (e) => mine() && this.onUtxos(e));
  }

  /**
   * Connects several candidates at once; the first ready node wins (ADR 0033).
   * The others are disconnected, never freed (kaspa-wasm: free() leaks while a call is running).
   */
  private async race(makers: (() => RpcClient)[], startedAt: number, onResolverFail?: () => void): Promise<boolean> {
    if (!makers.length) return false;
    let winner: RpcClient | null = null;
    const candidates = makers.map((make) => ({ make, rpc: null as RpcClient | null, controller: new AbortController() }));
    const stop = ({ controller, rpc }: (typeof candidates)[number]) => {
      if (controller.signal.aborted) return;
      controller.abort();
      void rpc?.disconnect().catch(() => undefined);
    };
    const attempts = candidates.map(async (candidate, i) => {
      try {
        const rpc = (candidate.rpc = candidate.make());
        await withTimeout(
          this.preparePrimary(rpc, candidate.controller.signal, (info) => {
            if (winner) return;
            this.activatePrimary(rpc, info, startedAt);
            winner = rpc;
          }),
          PRIMARY_READY_TIMEOUT_MS,
        );
      } catch (err) {
        if (!candidate.controller.signal.aborted) {
          if (i === 0) onResolverFail?.();
          stop(candidate);
        }
        throw err;
      }
    });
    try {
      await Promise.any(attempts);
      return true;
    } catch (err) {
      this.lastError = errorText(err instanceof AggregateError ? err.errors[0] : err);
      return false;
    } finally {
      for (const candidate of candidates) if (candidate.rpc !== winner) stop(candidate);
    }
  }

  /**
   * (Re)connect the main node (ADR 0030, 0033): the resolver and the two best known nodes at once,
   * the first ready one wins. If none works, the remaining known nodes, again at once.
   * If the resolver has only just failed, it is left out for one minute.
   */
  private async connectPrimary(reason: string): Promise<void> {
    if (this.connectingPrimary) return;
    this.connectingPrimary = true;
    const old = this.rpc;
    const oldUrl = this.nodeUrl;
    this.rpc = null;
    if (reason !== 'start') console.info('[kasgames] reconnecting main node:', reason, oldUrl);
    this.setState('connecting');
    try {
      if (old) await withTimeout(old.disconnect(), 3000).catch(() => undefined);
      const resolverFresh = performance.now() - this.resolverFailedAt > 60_000;
      const direct = nodeCandidates(reason === 'stale' ? [oldUrl] : []).map((url) => () => new kaspa.RpcClient({ url, networkId: NETWORK }));
      const first = [
        ...(resolverFresh ? [() => new kaspa.RpcClient({ resolver: new kaspa.Resolver(), networkId: NETWORK })] : []),
        ...direct.slice(0, 2),
      ];
      const t0 = performance.now();
      const ready =
        (await this.race(first, t0, resolverFresh ? () => (this.resolverFailedAt = performance.now()) : undefined)) ||
        (await this.race(direct.slice(2), t0));
      if (ready) void this.fillBackups();
      else this.setState('disconnected');
    } finally {
      this.connectingPrimary = false;
    }
  }

  private async preparePrimary(rpc: RpcClient, signal: AbortSignal, onReady: (info: ServerInfo) => void): Promise<void> {
    await rpc.connect({ timeoutDuration: 6000, blockAsyncConnect: true, strategy: 'fallback' });
    signal.throwIfAborted();
    const info = await rpc.getServerInfo();
    signal.throwIfAborted();
    if (info.networkId !== NETWORK || !info.isSynced || !info.hasUtxoIndex) {
      throw new Error('Node is not synced on this network or has no UTXO index.');
    }

    await Promise.all([rpc.subscribeVirtualDaaScoreChanged(), rpc.subscribeBlockAdded()]);
    // When reconnecting, the watched addresses may change. Sync them before switching to the main node.
    let subscribed = new Set<string>();
    while (true) {
      signal.throwIfAborted();
      const watched = new Set(this.watched);
      const added = [...watched].filter((address) => !subscribed.has(address));
      const removed = [...subscribed].filter((address) => !watched.has(address));
      if (!added.length && !removed.length) {
        if (!rpc.isConnected) throw new Error('Node disconnected during setup.');
        // Take over the winner in the same step, before watch() can change the address set again.
        onReady(info);
        return;
      }
      if (removed.length) await rpc.unsubscribeUtxosChanged(removed);
      signal.throwIfAborted();
      if (added.length) await rpc.subscribeUtxosChanged(added);
      subscribed = watched;
    }
  }

  private activatePrimary(rpc: RpcClient, info: ServerInfo, startedAt: number): void {
    this.attach(rpc);
    this.rpc = rpc;
    this.nodeUrl = rpc.url ?? '';
    this.serverVersion = info.serverVersion;
    this.synced = info.isSynced;
    this.lastError = '';
    this.updateDaa(toBigInt(info.virtualDaaScore));
    this.lastDaaAt = performance.now();
    rememberNode(this.nodeUrl);
    this.setState('connected');
    console.info('[kasgames] main node ready', this.nodeUrl, Math.round(this.lastDaaAt - startedAt), 'ms');
  }

  /** URLs of the nodes that receive every transaction: main node first */
  get submitNodes(): string[] {
    return [this.nodeUrl, ...[...this.backups.keys()].filter((u) => u !== this.nodeUrl)].filter(Boolean);
  }

  /** Next URL for an extra node: from the resolver, otherwise from the known nodes */
  private async nextBackupUrl(resolver: Resolver): Promise<string | null> {
    const taken = [this.nodeUrl, ...this.backups.keys()];
    if (performance.now() - this.resolverFailedAt > 60_000) {
      try {
        const url = await withTimeout(resolver.getUrl('borsh', NETWORK), 6000);
        if (url && !taken.includes(url)) return url;
      } catch {
        this.resolverFailedAt = performance.now();
      }
    }
    return nodeCandidates(taken)[0] ?? null;
  }

  /**
   * ADR 0026: connect up to BACKUP_NODES more nodes, distinct from the main node.
   * Without subscriptions, for sending only. If one drops out, it is refilled after a pause.
   */
  private async fillBackups(): Promise<void> {
    if (this.fillingBackups || BACKUP_NODES <= 0) return;
    this.fillingBackups = true;
    const failed = new Set<string>();
    try {
      const resolver = new kaspa.Resolver();
      // An extra node that has since become the main node does not count
      const extra = () => [...this.backups.keys()].filter((u) => u !== this.nodeUrl).length;
      for (let tries = 0; extra() < BACKUP_NODES && tries < 3 * BACKUP_NODES + 2; tries++) {
        const url = await this.nextBackupUrl(resolver);
        if (!url) break;
        if (failed.has(url)) continue;
        const rpc = new kaspa.RpcClient({ url, networkId: NETWORK });
        try {
          // Every step with a time limit: a node that accepts the connection but does not answer must not block refilling
          await withTimeout(rpc.connect({ timeoutDuration: 6000, blockAsyncConnect: true, strategy: 'fallback' }), 8000);
          const info = await withTimeout(rpc.getServerInfo(), 6000);
          if (!info.isSynced || info.networkId !== NETWORK) throw new Error('node not synced on this network');
        } catch {
          failed.add(url);
          rpc.disconnect().catch(() => undefined);
          continue;
        }
        rpc.addEventListener('disconnect', () => {
          if (this.backups.get(url) !== rpc) return;
          this.backups.delete(url);
          this.broadcaster.forget(url);
          setTimeout(() => void this.fillBackups(), 10_000);
        });
        this.backups.set(url, rpc);
        rememberNode(url);
      }
    } finally {
      this.fillingBackups = false;
    }
  }

  private updateDaa(daa: bigint): void {
    if (daa <= this.daa) return;
    this.daa = daa;
    const t = performance.now();
    this.lastDaaAt = t;
    this.daaSamples.push([t, daa]);
    while (this.daaSamples.length > 2 && t - (this.daaSamples[0]?.[0] ?? t) > 15_000) this.daaSamples.shift();
    this.emit('daa', daa);
  }

  private onDaa(e: RpcEvent): void {
    // Sign of life even when a freshly connected node still lags a little
    this.lastDaaAt = performance.now();
    const data = e.data;
    const value = isRecord(data) ? data.virtualDaaScore : data;
    const daa = toBigInt(value);
    if (daa) this.updateDaa(daa);
  }

  private onBlock(e: RpcEvent): void {
    const data = e.data;
    if (!isRecord(data) || !isRecord(data.block)) return;
    const block = data.block;
    const header = isRecord(block.header) ? block.header : {};
    const verbose = isRecord(block.verboseData) ? block.verboseData : {};
    let txIds: string[] = [];
    if (Array.isArray(verbose.transactionIds)) {
      txIds = verbose.transactionIds.filter((id): id is string => typeof id === 'string');
    } else if (Array.isArray(block.transactions)) {
      for (const tx of block.transactions) {
        if (isRecord(tx) && isRecord(tx.verboseData) && typeof tx.verboseData.transactionId === 'string') txIds.push(tx.verboseData.transactionId);
      }
    }
    const receivedAt = performance.now();
    this.blockTimes.push(receivedAt);
    while (this.blockTimes.length && receivedAt - (this.blockTimes[0] ?? receivedAt) > 10_000) this.blockTimes.shift();
    const hash = typeof verbose.hash === 'string' ? verbose.hash : typeof header.hash === 'string' ? header.hash : undefined;
    this.emit('block', { daaScore: toBigInt(header.daaScore), hash, txIds, receivedAt });
  }

  private onUtxos(e: RpcEvent): void {
    const data = e.data;
    if (!isRecord(data)) return;
    const added = (Array.isArray(data.added) ? data.added : []).filter(isRecord).map(toUtxo).filter((u): u is Utxo => u !== null);
    const removedTxIds = (Array.isArray(data.removed) ? data.removed : [])
      .filter(isRecord)
      .map((r) => (isRecord(r.outpoint) && typeof r.outpoint.transactionId === 'string' ? r.outpoint.transactionId : null))
      .filter((id): id is string => id !== null);
    this.emit('utxos', { added, removedTxIds });
  }

  /** Measured DAA scores per second (Testnet-10 fluctuates between 5 and 10). */
  daaPerSecond(): number {
    const first = this.daaSamples[0];
    const last = this.daaSamples[this.daaSamples.length - 1];
    if (!first || !last || last[0] - first[0] < 2000) return 10;
    const rate = Number(last[1] - first[1]) / ((last[0] - first[0]) / 1000);
    return rate > 0.5 ? rate : 10;
  }

  /** Received blocks per second over the last 10 seconds. */
  blocksPerSecond(): number | null {
    const first = this.blockTimes[0];
    const last = this.blockTimes[this.blockTimes.length - 1];
    if (first === undefined || last === undefined || last - first < 2000) return null;
    return (this.blockTimes.length - 1) / ((last - first) / 1000);
  }

  async watch(address: string): Promise<void> {
    if (this.watched.has(address)) return;
    this.watched.add(address);
    const rpc = this.rpc;
    if (this.state !== 'connected' || !rpc) return;
    try {
      await withTimeout(rpc.subscribeUtxosChanged([address]), SUBSCRIPTION_TIMEOUT_MS);
    } catch (err) {
      if (rpc !== this.rpc || !this.watched.has(address)) return;
      this.lastError = errorText(err);
      void this.connectPrimary('stale');
    }
  }

  async unwatch(address: string): Promise<void> {
    if (!this.watched.delete(address)) return;
    if (this.state === 'connected' && this.rpc) {
      try {
        await withTimeout(this.rpc.unsubscribeUtxosChanged([address]), SUBSCRIPTION_TIMEOUT_MS);
      } catch {
        // never mind, the connection may already be gone
      }
    }
  }

  private requireRpc(): RpcClient {
    if (!this.rpc || this.state !== 'connected') throw new Error('No connection to the Kaspa network.');
    return this.rpc;
  }

  async getUtxos(address: string): Promise<Utxo[]> {
    const primary = this.rpc;
    const read = async (rpc: RpcClient): Promise<Utxo[]> => {
      const { entries } = await rpc.getUtxosByAddresses([address]);
      return entries.map(toUtxo).filter((u): u is Utxo => u !== null);
    };
    try {
      return await withTimeout(read(this.requireRpc()), BALANCE_READ_TIMEOUT_MS);
    } catch (primaryError) {
      const alternatives = [...this.backups.values()].filter((rpc) => rpc.isConnected && rpc.url !== primary?.url);
      if (this.rpc && this.rpc !== primary && this.state === 'connected') alternatives.unshift(this.rpc);
      if (alternatives.length) {
        const readAlternative = async (rpc: RpcClient) => {
          const info = await rpc.getServerInfo();
          // A node that lags noticeably can return an old, empty balance.
          if (info.networkId !== NETWORK || !info.isSynced || !info.hasUtxoIndex || toBigInt(info.virtualDaaScore) + 20n < this.daa) {
            throw new Error('Node is not ready to check the balance.');
          }
          return read(rpc);
        };
        try {
          return await Promise.any(alternatives.map((rpc) => withTimeout(readAlternative(rpc), BALANCE_READ_TIMEOUT_MS)));
        } catch {
          // All read candidates have failed.
        }
      }
      if (primary && primary === this.rpc && this.state === 'connected') void this.connectPrimary('stale');
      throw primaryError;
    }
  }

  /** Fee rate of the priority tier according to the node, at least the minimum fee rate. */
  async feeRate(): Promise<number> {
    try {
      const est = await withTimeout(this.requireRpc().getFeeEstimate({}), FEE_ESTIMATE_TIMEOUT_MS);
      const rate = Number(est?.estimate?.priorityBucket?.feerate ?? MIN_FEERATE);
      return Number.isFinite(rate) && rate > MIN_FEERATE ? rate : MIN_FEERATE;
    } catch {
      return MIN_FEERATE;
    }
  }

  /**
   * Hands the transaction to the main node and all extra nodes at once (ADR 0026).
   * Accepted as soon as one accepts; rejected only when all reject.
   */
  async submit(tx: Transaction): Promise<string> {
    const send = (rpc: RpcClient) => async () => (await rpc.submitTransaction({ transaction: tx, allowOrphan: false }))?.transactionId ?? tx.id;
    const nodes: BroadcastNode[] = [];
    // Main node first; if it is gone right now, the extra nodes keep sending on their own
    if (this.rpc && this.state === 'connected') nodes.push({ id: this.nodeUrl || 'primary', submit: send(this.rpc) });
    for (const [url, rpc] of this.backups) if (url !== this.nodeUrl && rpc.isConnected) nodes.push({ id: url, submit: send(rpc) });
    // Parents for the per-node ordering; free the Wasm copies right away
    const parents: string[] = [];
    for (const input of tx.inputs) {
      const outpoint = input.previousOutpoint;
      parents.push(outpoint.transactionId);
      outpoint.free();
      input.free();
    }
    return this.broadcaster.send(nodes, { id: tx.id, parents });
  }

  /** Waits until the connection is up. */
  waitForConnection(timeoutMs = 30_000): Promise<boolean> {
    return waitForState(this, timeoutMs);
  }
}

/**
 * What game and display need from the chain. In the dev server the simulated chain
 * steps in for it (`src/dev/demoChain.ts`).
 */
export type Chain = Pick<
  ChainWatcher,
  'state' | 'daa' | 'synced' | 'on' | 'start' | 'watch' | 'unwatch' | 'getUtxos' | 'feeRate' | 'submit' | 'waitForConnection' | 'daaPerSecond' | 'blocksPerSecond'
>;

/** Waits until a chain is connected (`false` after `timeoutMs`). */
export function waitForState(chain: Pick<Chain, 'state' | 'on'>, timeoutMs: number): Promise<boolean> {
  if (chain.state === 'connected') return Promise.resolve(true);
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      off();
      resolve(false);
    }, timeoutMs);
    const off = chain.on('state', (s) => {
      if (s === 'connected') {
        clearTimeout(timer);
        off();
        resolve(true);
      }
    });
  });
}
