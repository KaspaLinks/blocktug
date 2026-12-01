// A whole session against the simulated chain: deposit → 9 lanes → round → payout.
// Real transactions from the SDK, a real key store (fake-indexeddb); only node and miner are simulated.
import 'fake-indexeddb/auto';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { DEPOSIT_SOMPI, LANE_COUNT } from '../src/config';
import { DemoChain } from '../src/dev/demoChain';
import { Game } from '../src/game/game';
import { sleep } from '../src/lib/format';
import { depositView } from '../src/ui/views';
import { createStoredSession, listStoredSessions, updateStoredSession } from '../src/wallet/keyStore';
import { SessionWallet, generatePrivateKeyHex, sumAmounts } from '../src/wallet/sessionWallet';
import { loadSdkForTests } from './sdk';

// Every demo session in this file stands for its own browser tab.
vi.mock('../src/lib/tabLock', () => ({ acquireTabLock: async () => true }));

const FAST = { bps: 200, submitMs: [1, 3] as const, propagationMs: [0, 5] as const };

async function until(cond: () => boolean, timeoutMs: number, what: string): Promise<void> {
  const end = performance.now() + timeoutMs;
  while (!cond()) {
    if (performance.now() > end) throw new Error(`Zeit abgelaufen: ${what}`);
    await sleep(10);
  }
}

let chain: DemoChain | null = null;
beforeAll(() => loadSdkForTests());
afterEach(() => chain?.stop());

describe('Demo chain', () => {
  it('puts a child into the block after its parent at the earliest and rejects double spends', async () => {
    chain = new DemoChain({ ...FAST, bps: 50 });
    chain.start();
    const wallet = new SessionWallet(generatePrivateKeyHex());
    chain.fund(wallet.address, 200_000_000n);
    await until(() => chain!.included === 1, 2000, 'deposit in a block');
    const [coin] = await chain.getUtxos(wallet.address);
    const fee = wallet.pullFee(100);
    const a = wallet.buildPull(coin!, fee);
    const b = wallet.buildPull(a.next, fee);
    const blocks: { daa: bigint; ids: string[] }[] = [];
    chain.on('block', (blk) => blocks.push({ daa: blk.daaScore, ids: blk.txIds }));
    await chain.submit(a.tx);
    await chain.submit(b.tx);
    // a different fee: a real double spend, not the same transaction again
    await expect(chain.submit(wallet.buildPull(coin!, fee + 1n).tx)).rejects.toThrow(/already spent|unknown/);
    await until(() => chain!.included === 3, 2000, 'both pulls in a block');
    const daaOf = (id: string) => blocks.find((blk) => blk.ids.includes(id))?.daa ?? 0n;
    expect(daaOf(b.tx.id)).toBeGreaterThan(daaOf(a.tx.id));
    const [rest] = await chain.getUtxos(wallet.address);
    expect(rest?.amount).toBe(200_000_000n - 2n * fee);
  });
});

describe('Demo session', () => {
  it('keeps a stored deposit after an RPC drop and later recognises the balance at the same address', async () => {
    chain = new DemoChain(FAST);
    const c = chain;
    const network = 'deposit-resume-test';
    const returnAddress = new SessionWallet(generatePrivateKeyHex()).address;
    const saved = async () => {
      const privateKeyHex = generatePrivateKeyHex();
      const { address } = new SessionWallet(privateKeyHex);
      return createStoredSession({ privateKeyHex, address, returnAddress, network, playerName: 'Demo Resume' });
    };
    const closed = await saved();
    await updateStoredSession(closed.id, { status: 'closed', closedAt: Date.now() });
    const deposit = await saved();
    vi.spyOn(c, 'getUtxos')
      .mockRejectedValueOnce(new Error('WebSocket disconnected'))
      .mockRejectedValueOnce(new Error('WebSocket disconnected'));
    const game = new Game({ chain: c, storageNetwork: network, fund: (address, sompi) => c.fund(address, sompi) });
    await game.boot();
    await until(() => game.depositCheck === 'retrying', 1000, 'deposit status after the connection dropped');
    expect(game.view.kind).toBe('deposit');
    expect(game.wallet?.address).toBe(deposit.address);
    expect(game.notice).toBeNull();
    expect(depositView(game)).toContain('Checking your deposit');
    expect(depositView(game)).not.toContain('Copy address');
    expect(depositView(game)).not.toContain('Received:');

    c.fund(deposit.address, DEPOSIT_SOMPI);
    await until(() => game.view.kind === 'ready', 4000, 'deposit recognised after retrying');
    expect(game.session?.id).toBe(deposit.id);
    expect(await listStoredSessions(network)).toHaveLength(2);
    await game.endSession();
  }, 12_000);

  it('shows the automatic check and lets an error before sending be retried with the same deposit', async () => {
    chain = new DemoChain(FAST);
    const c = chain;
    const game = new Game({ chain: c, storageNetwork: 'deposit-retry-test', fund: (address, sompi) => c.fund(address, sompi) });
    await game.boot();
    game.goToReturnAddress();
    await game.confirmReturnAddress(game.returnAddressDraft, 'Demo Retry');
    const wallet = game.wallet!;
    const setup = vi.spyOn(wallet, 'buildSplit').mockImplementationOnce(() => { throw new Error('test signing failure'); });
    await until(() => game.depositCheck === 'verified', 1000, 'Erster Guthabenstand');
    expect(depositView(game)).toMatch(/class="spin"[^>]*><\/span>Waiting for your deposit/);

    c.fund(wallet.address, DEPOSIT_SOMPI / 2n);
    await until(() => game.balance === DEPOSIT_SOMPI / 2n, 3000, 'Teilzahlung erkannt');
    expect(depositView(game)).toContain('Still waiting for 5 tKAS');

    game.demoDeposit();
    await until(() => game.view.kind === 'deposit' && game.view.preparationFailed !== undefined, 3000, 'Einrichtung fehlgeschlagen');
    expect(game.balance).toBe(DEPOSIT_SOMPI);
    const failed = depositView(game);
    expect(failed).toContain('Deposit received');
    expect(failed).toContain('Try again');
    expect(failed).toContain('Return funds');
    expect(failed).not.toContain('qr-box');
    await game.refreshBalance();
    expect(setup).toHaveBeenCalledOnce();

    // The node accepted the split, but its answer never arrives.
    const submit = c.submit.bind(c);
    const broadcast = vi.spyOn(c, 'submit').mockImplementationOnce(async (tx) => {
      await submit(tx);
      throw new Error('WebSocket disconnected after submit');
    });
    await game.retryPreparation();
    expect(game.view.kind).toBe('ready');
    expect(game.session?.status).toBe('active');
    expect(broadcast).toHaveBeenCalledOnce();
    await game.endSession();
  }, 15_000);

  it('resumes an already sent split after a reload', async () => {
    chain = new DemoChain(FAST);
    const c = chain;
    c.start();
    const network = 'pending-split-resume-test';
    const privateKeyHex = generatePrivateKeyHex();
    const wallet = new SessionWallet(privateKeyHex);
    const returnAddress = new SessionWallet(generatePrivateKeyHex()).address;
    const stored = await createStoredSession({ privateKeyHex, address: wallet.address, returnAddress, network });
    c.fund(wallet.address, DEPOSIT_SOMPI);
    await until(() => c.included === 1, 2000, 'deposit in a block');

    const feeRate = await c.feeRate();
    const split = wallet.buildSplit(await c.getUtxos(wallet.address), returnAddress, feeRate);
    await updateStoredSession(stored.id, { pendingSplit: { txId: split.tx.id, pullFee: wallet.pullFee(feeRate).toString(), refund: '0' } });
    await c.submit(split.tx);
    const broadcast = vi.spyOn(c, 'submit');
    const game = new Game({ chain: c, storageNetwork: network });
    await game.boot();
    await until(() => game.view.kind === 'ready', 4000, 'stored split confirmed');
    expect(game.session?.id).toBe(stored.id);
    expect(game.session?.pendingSplit).toBeUndefined();
    expect(game.lanes?.usable(game.pullFee)).toBe(LANE_COUNT);
    expect(broadcast).not.toHaveBeenCalled();
    await game.endSession();
  }, 12_000);

  it('finishes a requested payout after reopening and retains recovery for late deposits', async () => {
    chain = new DemoChain(FAST);
    const c = chain;
    c.start();
    const network = 'payout-resume-test';
    const returnAddress = new SessionWallet(generatePrivateKeyHex()).address;
    const privateKeyHex = generatePrivateKeyHex();
    const { address } = new SessionWallet(privateKeyHex);
    const stored = await createStoredSession({ privateKeyHex, address, returnAddress, network });
    await updateStoredSession(stored.id, { status: 'payout' });
    c.fund(address, DEPOSIT_SOMPI);
    await until(() => c.included === 1, 2000, 'deposit in a block');

    await new Game({ chain: c, storageNetwork: network }).boot();
    expect(await c.getUtxos(address)).toHaveLength(0);
    expect((await listStoredSessions(network))[0]).toMatchObject({ status: 'closed', payout: { to: returnAddress } });
    const paid = sumAmounts(await c.getUtxos(returnAddress));
    expect(paid).toBeGreaterThan(0n);

    c.fund(address, DEPOSIT_SOMPI);
    await until(() => c.included === 3, 2000, 'late deposit in a block');
    await new Game({ chain: c, storageNetwork: network }).boot();
    expect(await c.getUtxos(address)).toHaveLength(0);
    expect(sumAmounts(await c.getUtxos(returnAddress))).toBeGreaterThan(paid);
  }, 12_000);

  it('resumes only the newest open session and pays out older open ones instead of leaving them behind', async () => {
    chain = new DemoChain(FAST);
    const c = chain;
    c.start();
    const network = 'older-open-session-test';
    const oldReturn = new SessionWallet(generatePrivateKeyHex()).address;
    const oldKey = generatePrivateKeyHex();
    const oldAddress = new SessionWallet(oldKey).address;
    await createStoredSession({ privateKeyHex: oldKey, address: oldAddress, returnAddress: oldReturn, network });
    const newKey = generatePrivateKeyHex();
    const newAddress = new SessionWallet(newKey).address;
    const current = await createStoredSession({ privateKeyHex: newKey, address: newAddress, returnAddress: oldReturn, network });
    await updateStoredSession(current.id, { status: 'active' });
    c.fund(oldAddress, DEPOSIT_SOMPI);
    c.fund(newAddress, DEPOSIT_SOMPI);
    await until(() => c.included === 2, 2000, 'both deposits in a block');

    const game = new Game({ chain: c, storageNetwork: network });
    await game.boot();
    expect(game.view.kind).toBe('ready');
    expect(game.session?.id).toBe(current.id);
    expect(await c.getUtxos(oldAddress)).toHaveLength(0);
    expect(sumAmounts(await c.getUtxos(oldReturn))).toBeGreaterThan(0n);
    expect(sumAmounts(await c.getUtxos(newAddress))).toBe(DEPOSIT_SOMPI);
    const stored = await listStoredSessions(network);
    expect(stored.find((x) => x.address === oldAddress)?.status).toBe('closed');
    expect(stored.find((x) => x.id === current.id)?.status).toBe('active');
  }, 12_000);

  it('plays deposit, round and payout through to an empty session wallet', { timeout: 40_000 }, async () => {
    chain = new DemoChain(FAST);
    const c = chain;
    const game = new Game({ chain: c, storageNetwork: 'demo-test', fund: (address, sompi) => c.fund(address, sompi) });
    await game.boot();
    expect(game.view.kind).toBe('home');

    game.goToReturnAddress();
    const returnAddress = game.returnAddressDraft;
    expect(returnAddress).toMatch(/^kaspatest:/);
    // Without a valid name it does not continue (ADR 0023)
    await game.confirmReturnAddress(returnAddress, 'K');
    expect(game.view.kind).toBe('returnAddress');
    expect(game.nameError).toMatch(/at least 3/);
    await game.confirmReturnAddress(returnAddress, '  Demo   Tester ');
    expect(game.view.kind).toBe('deposit');
    expect(game.playerName).toBe('Demo Tester');
    expect(game.session?.playerName).toBe('Demo Tester');
    const sessionAddress = game.wallet!.address;

    game.demoDeposit();
    await until(() => game.view.kind === 'ready', 10_000, 'lanes ready');
    expect(game.lanes?.usable(game.pullFee)).toBe(LANE_COUNT);
    expect(game.session?.status).toBe('active');

    const roundDone = game.startRound();
    const hammer = setInterval(() => game.round?.input(), 30);
    await roundDone;
    clearInterval(hammer);
    expect(game.view.kind).toBe('result');
    const score = game.lastResult!.score;
    expect(game.lastResult!.interrupted).toBe(false);
    expect(score.failed).toBe(0);
    expect(score.counted).toBeGreaterThan(5);
    expect(score.counted).toBe(score.sent - score.outsideWindow - score.unconfirmed);
    await until(() => !game.settling, 10_000, 'round settlement');

    // Safari can discard the page in the background. A new app instance must
    // restore the existing lanes from current UTXOs without submitting a payout.
    const saved = game.session!;
    const broadcast = vi.spyOn(c, 'submit');
    const resumed = new Game({ chain: c, storageNetwork: 'demo-test', fund: (address, sompi) => c.fund(address, sompi) });
    vi.spyOn(c, 'getUtxos').mockRejectedValueOnce(new Error('WebSocket disconnected'));
    await resumed.boot();
    expect(resumed.view.kind).toBe('recoveryPending');
    await resumed.retryRecovery();
    expect(resumed.view.kind).toBe('ready');
    expect(resumed.session?.id).toBe(saved.id);
    expect(resumed.wallet?.address).toBe(sessionAddress);
    expect(resumed.session?.returnAddress).toBe(returnAddress);
    expect(resumed.playerName).toBe('Demo Tester');
    expect(resumed.canPlayAnotherRound).toBe(true);
    const currentCoins = await c.getUtxos(sessionAddress);
    expect(resumed.balance).toBe(sumAmounts(currentCoins));
    expect(resumed.lanes?.lanes.map((lane) => lane.tip)).toEqual(currentCoins);
    expect(broadcast).not.toHaveBeenCalled();
    expect(await c.getUtxos(returnAddress)).toHaveLength(0);

    const submit = c.submit.bind(c);
    let statusAtBroadcast: string | undefined;
    broadcast.mockImplementationOnce(async (tx) => {
      statusAtBroadcast = (await listStoredSessions('demo-test'))[0]?.status;
      return submit(tx);
    });
    await resumed.endSession();
    expect(statusAtBroadcast).toBe('payout');
    expect(resumed.view.kind).toBe('done');
    expect(await c.getUtxos(sessionAddress)).toHaveLength(0);
    const paid = sumAmounts(await c.getUtxos(returnAddress));
    expect(paid.toString()).toBe(resumed.lastPayout!.amount);
    // deposit minus splitting (≈ 0.08), pulls and payout
    const fees = DEPOSIT_SOMPI - paid;
    expect(fees).toBeGreaterThan(game.lastResult!.feesSompi);
    expect(fees).toBeLessThan(game.lastResult!.feesSompi + 12_000_000n);
  });
});
