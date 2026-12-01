import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChainWatcher } from '../src/chain/chainWatcher';

type Plan = {
  connectDelay?: number;
  info?: 'rpc-error' | 'unsynced' | 'wrong-network' | 'no-utxo-index';
  hang?: 'connect' | 'blocks' | 'utxos';
  utxoDelay?: number;
  daa?: bigint;
  balance?: 'disconnect' | 'hang' | 'funded';
  feeEstimate?: 'hang' | number;
};

const rpc = vi.hoisted(() => {
  const plans = new Map<string, Plan>();
  const clients = new Map<string, Client>();
  const resolverUrl = 'wss://resolver.example';
  let urls: string[] = [];
  let backupCount = 0;
  const forever = () => new Promise<never>(() => undefined);
  const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

  class Client {
    readonly url: string;
    isConnected = false;
    private readonly plan: Plan;

    constructor({ url = resolverUrl }: { url?: string }) {
      this.url = url;
      this.plan = plans.get(url) ?? {};
      clients.set(url, this);
    }

    async connect() {
      if (this.plan.hang === 'connect') await forever();
      await delay(this.plan.connectDelay ?? 1);
      this.isConnected = true;
    }

    disconnect = vi.fn(async () => { this.isConnected = false; });
    addEventListener = vi.fn();

    async getServerInfo() {
      if (this.plan.info === 'rpc-error') throw new Error('RPC unavailable');
      return {
        serverVersion: 'mock',
        networkId: this.plan.info === 'wrong-network' ? 'testnet-10' : 'mainnet',
        isSynced: this.plan.info !== 'unsynced',
        hasUtxoIndex: this.plan.info !== 'no-utxo-index',
        virtualDaaScore: this.plan.daa ?? 100n,
      };
    }

    async subscribeVirtualDaaScoreChanged() {}

    async subscribeBlockAdded() {
      if (this.plan.hang === 'blocks') await forever();
    }

    subscribeUtxosChanged = vi.fn(async (_addresses: string[]) => {
      if (this.plan.hang === 'utxos') await forever();
      if (this.plan.utxoDelay) await delay(this.plan.utxoDelay);
    });

    unsubscribeUtxosChanged = vi.fn(async (_addresses: string[]) => {});
    getUtxosByAddresses = vi.fn(async (_addresses: string[]) => {
      if (this.plan.balance === 'disconnect') throw new Error('RPC Server: WebSocket disconnected');
      if (this.plan.balance === 'hang') return forever();
      const entries = this.plan.balance === 'funded'
        ? [{ outpoint: { transactionId: 'aa'.repeat(32), index: 0 }, amount: 1_000_000_000n, blockDaaScore: 100n }]
        : [];
      return { entries };
    });

    async getFeeEstimate() {
      if (this.plan.feeEstimate === 'hang') return forever();
      return { estimate: { priorityBucket: { feerate: this.plan.feeEstimate } } };
    }
  }

  return {
    Client,
    Resolver: class { async getUrl() { return urls.at(-1); } },
    clients,
    plans,
    resolverUrl,
    setUrls: (value: string[]) => { urls = value; },
    candidates: (excluded: string[]) => urls.filter((url) => !excluded.includes(url)),
    setBackupCount: (value: number) => { backupCount = value; },
    getBackupCount: () => backupCount,
  };
});

vi.mock('../src/kaspa/sdk', () => ({ kaspa: { Resolver: rpc.Resolver, RpcClient: rpc.Client } }));
vi.mock('../src/config', () => ({ NETWORK: 'mainnet', MIN_FEERATE: 100, get BACKUP_NODES() { return rpc.getBackupCount(); } }));
vi.mock('../src/chain/knownNodes', () => ({ nodeCandidates: rpc.candidates, rememberNode: vi.fn() }));

const fast = 'wss://fast.example';
const healthy = 'wss://healthy.example';
const fallback = 'wss://fallback.example';

describe('Race for the main node (ADR 0033)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('document', new EventTarget());
    vi.stubGlobal('window', new EventTarget());
    rpc.plans.clear();
    rpc.clients.clear();
    rpc.setBackupCount(0);
    rpc.setUrls([fast, healthy, fallback]);
    rpc.plans.set(rpc.resolverUrl, { hang: 'connect' });
    rpc.plans.set(healthy, { connectDelay: 30 });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it.each<NonNullable<Plan['info']>>(['rpc-error', 'unsynced', 'wrong-network', 'no-utxo-index'])(
    'skips the fastest WebSocket on %s and takes the ready node',
    async (info) => {
      rpc.plans.set(fast, { info });
      const watcher = new ChainWatcher();
      watcher.start();

      await vi.advanceTimersByTimeAsync(1);
      expect(watcher.state).toBe('connecting');
      await vi.advanceTimersByTimeAsync(30);
      expect(watcher.state).toBe('connected');
      expect(watcher.nodeUrl).toBe(healthy);
      expect(watcher.lastError).toBe('');
      expect(rpc.clients.get(fast)?.disconnect).toHaveBeenCalledOnce();
      expect(rpc.clients.get(rpc.resolverUrl)?.disconnect).toHaveBeenCalledOnce();
      expect(rpc.clients.get(healthy)?.disconnect).not.toHaveBeenCalled();
      expect(rpc.clients.has(fallback)).toBe(false);
    },
  );

  it.each(['blocks', 'utxos'] as const)('falls back to the second group on a hanging %s subscription', async (hang) => {
    rpc.plans.set(fast, { hang });
    rpc.plans.set(healthy, { info: 'rpc-error' });
    const watcher = new ChainWatcher();
    await watcher.watch('session');
    watcher.start();

    await vi.advanceTimersByTimeAsync(8999);
    expect(watcher.state).toBe('connecting');
    expect(rpc.clients.has(fallback)).toBe(false);
    await vi.advanceTimersByTimeAsync(2);
    expect(watcher.state).toBe('connected');
    expect(watcher.nodeUrl).toBe(fallback);
    expect(rpc.clients.get(fast)?.disconnect).toHaveBeenCalledOnce();
    expect(rpc.clients.get(fallback)?.subscribeUtxosChanged).toHaveBeenCalledWith(['session']);
  });

  it('applies address changes during setup before switching to connected', async () => {
    rpc.plans.set(fast, { utxoDelay: 5 });
    const watcher = new ChainWatcher();
    await watcher.watch('first-session');
    watcher.start();
    await vi.advanceTimersByTimeAsync(2);
    const client = rpc.clients.get(fast)!;
    expect(client.subscribeUtxosChanged).toHaveBeenCalledWith(['first-session']);

    await watcher.unwatch('first-session');
    await watcher.watch('new-session');
    await vi.advanceTimersByTimeAsync(10);
    expect(client.unsubscribeUtxosChanged).toHaveBeenCalledWith(['first-session']);
    expect(client.subscribeUtxosChanged).toHaveBeenLastCalledWith(['new-session']);
    expect(watcher.state).toBe('connected');
  });

  it('switches the main node when a new UTXO subscription hangs during operation', async () => {
    rpc.plans.set(fast, { hang: 'utxos' });
    const watcher = new ChainWatcher();
    watcher.start();
    await vi.advanceTimersByTimeAsync(2);
    expect(watcher.nodeUrl).toBe(fast);
    const watching = watcher.watch('session');

    await vi.advanceTimersByTimeAsync(5100);
    await watching;
    expect(watcher.state).toBe('connected');
    expect(watcher.nodeUrl).toBe(fallback);
    expect(rpc.clients.get(fallback)?.subscribeUtxosChanged).toHaveBeenCalledWith(['session']);
  });

  it.each(['disconnect', 'hang'] as const)('reads the deposit from an extra node on a main-node %s', async (balance) => {
    rpc.setBackupCount(1);
    rpc.plans.set(fast, { balance });
    rpc.plans.set(fallback, { balance: 'funded' });
    const watcher = new ChainWatcher();
    watcher.start();
    await vi.advanceTimersByTimeAsync(50);
    expect(watcher.submitNodes).toContain(fallback);

    const read = watcher.getUtxos('session');
    await vi.advanceTimersByTimeAsync(4100);
    await expect(read).resolves.toMatchObject([{ amount: 1_000_000_000n }]);
  });

  it('does not treat an old empty balance from an extra node as zero on a connection error', async () => {
    rpc.setBackupCount(1);
    rpc.plans.set(fast, { balance: 'disconnect' });
    rpc.plans.set(fallback, { daa: 60n });
    const watcher = new ChainWatcher();
    watcher.start();
    await vi.advanceTimersByTimeAsync(50);
    expect(watcher.submitNodes).toContain(fallback);

    await expect(watcher.getUtxos('session')).rejects.toThrow('WebSocket disconnected');
    expect(rpc.clients.get(fallback)?.getUtxosByAddresses).not.toHaveBeenCalled();
  });

  it.each([['hang', 100], [150, 150]] as const)('returns a bounded answer for the fee query %s', async (feeEstimate, expected) => {
    rpc.plans.set(fast, { feeEstimate });
    const watcher = new ChainWatcher();
    watcher.start();
    await vi.advanceTimersByTimeAsync(50);
    expect(watcher.nodeUrl).toBe(fast);

    const rate = watcher.feeRate();
    await vi.advanceTimersByTimeAsync(3000);
    await expect(rate).resolves.toBe(expected);
  });
});
