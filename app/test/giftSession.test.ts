// A whole gift against the simulated chain (ADR 0040): the giver deposits 10 KAS into gift lanes,
// the friend opens the link, plays exactly one round, and everything left goes back to the giver.
// The demo node does not run scripts; the covenant itself is tested in covenant/gift_lane_v1_tests.rs.
import 'fake-indexeddb/auto';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { DEPOSIT_SOMPI, LANE_COUNT } from '../src/config';
import { DemoChain } from '../src/dev/demoChain';
import { Game } from '../src/game/game';
import { GIFT_PULLS_PER_LANE, parseGiftFragment } from '../src/gift/gift';
import { sleep } from '../src/lib/format';
import { REFLEX_TRIES } from '../src/game/reflexRound';
import { depositView, giftCreatedView, giftView, readyView, reflexResultView, resultView, returnAddressView } from '../src/ui/views';
import { listStoredSessions } from '../src/wallet/keyStore';
import { SessionWallet, generatePrivateKeyHex, sumAmounts } from '../src/wallet/sessionWallet';
import { loadSdkForTests } from './sdk';

vi.mock('../src/lib/tabLock', () => ({ acquireTabLock: async () => true }));

const FAST = { bps: 200, submitMs: [1, 3] as const, propagationMs: [0, 5] as const };

async function until(cond: () => boolean, timeoutMs: number, what: string): Promise<void> {
  const end = performance.now() + timeoutMs;
  while (!cond()) {
    if (performance.now() > end) throw new Error(`Timed out: ${what}`);
    await sleep(10);
  }
}

let chain: DemoChain | null = null;
beforeAll(() => loadSdkForTests());
afterEach(() => {
  chain?.stop();
  vi.unstubAllGlobals();
});

describe('Gift round', () => {
  it('creates a separate gift from the result and restores the same round and wallet', { timeout: 35_000 }, async () => {
    const c = chain = new DemoChain(FAST);
    const network = 'gift-from-result';
    const giver = new Game({ chain: c, storageNetwork: network, fund: (address, amount) => c.fund(address, amount) });
    const returnAddress = new SessionWallet(generatePrivateKeyHex()).address;
    await giver.boot();
    giver.giftsEnabled = true;
    giver.goToReturnAddress();
    await giver.confirmReturnAddress(returnAddress, 'Player');
    giver.demoDeposit();
    await until(() => giver.view.kind === 'ready', 5000, 'game funded');
    expect(readyView(giver)).toContain('data-action="gift-start"');
    const session = giver.session!;

    const round = giver.startRound();
    await until(() => giver.view.kind === 'round', 2000, 'round visible');
    giver.goToReturnAddress(true);
    expect(giver.view.kind).toBe('round');
    await round;
    await until(() => !giver.settling, 4000, 'result settled');
    const result = giver.lastResult;
    expect(result).not.toBeNull();
    const coins = await c.getUtxos(session.address);
    expect(resultView(giver)).toContain('data-action="gift-start"');

    giver.goToReturnAddress(true);
    expect(giver.returnAddressDraft).toBe(returnAddress);
    vi.stubGlobal('window', {});
    expect(returnAddressView(giver)).toContain('Back to game');
    await giver.goHome();
    expect(giver.lastResult).toBe(result);
    expect(giver.view.kind).toBe('result');
    giver.goToReturnAddress(true);
    await giver.confirmReturnAddress(returnAddress, 'Gift Sender');
    const gift = giver.session!;
    expect(gift.address).not.toBe(session.address);
    expect(gift.gift?.playSessionId).toBe(session.id);
    giver.demoDeposit();
    await until(() => giver.view.kind === 'giftCreated', 8000, 'gift funded');
    expect(giver.giftLink).toMatch(/#gift=/);
    expect(giftCreatedView(giver)).toContain('Continue playing');
    await giver.goHome();

    expect(giver.view.kind).toBe('result');
    expect(giver.lastResult).toBe(result);
    expect(giver.playerName).toBe('Player');
    expect(giver.session?.id).toBe(session.id);
    expect(giver.balance).toBe(sumAmounts(coins));
    expect(await c.getUtxos(session.address)).toEqual(coins);
    expect((await listStoredSessions(network)).find((item) => item.id === gift.id)?.status).toBe('gift');
  });

  it('resumes a gift deposit after a reload and keeps the original game active on cancel', { timeout: 25_000 }, async () => {
    const c = chain = new DemoChain(FAST);
    const network = 'gift-reload';
    const newGame = () => new Game({ chain: c, storageNetwork: network, fund: (address, amount) => c.fund(address, amount) });
    const giver = newGame();
    const returnAddress = new SessionWallet(generatePrivateKeyHex()).address;
    await giver.boot();
    giver.goToReturnAddress();
    await giver.confirmReturnAddress(returnAddress, 'Player');
    giver.demoDeposit();
    await until(() => giver.view.kind === 'ready', 5000, 'game funded');
    const session = giver.session!;
    const coins = await c.getUtxos(session.address);
    giver.goToReturnAddress(true);
    await giver.confirmReturnAddress(returnAddress, 'Giver');
    const gift = giver.session!;

    const broadcast = vi.spyOn(c, 'submit');
    const restored = newGame();
    await restored.boot();
    await until(() => restored.depositCheck === 'verified', 3000, 'gift balance verified');
    expect(restored.view.kind).toBe('deposit');
    expect(restored.session?.id).toBe(gift.id);
    expect(restored.wallet?.address).toBe(gift.address);
    expect(depositView(restored)).toContain('Cancel and return to game');
    expect(broadcast).not.toHaveBeenCalled();

    // Cancel with a partial gift deposit. The refund may spend only the gift inputs.
    c.fund(gift.address, DEPOSIT_SOMPI / 2n);
    await until(() => restored.balance === DEPOSIT_SOMPI / 2n, 3000, 'partial gift deposit received');
    await restored.cancelDeposit();
    expect(restored.view.kind).toBe('ready');
    expect(restored.session?.id).toBe(session.id);
    expect(restored.balance).toBe(sumAmounts(coins));
    expect(await c.getUtxos(session.address)).toEqual(coins);
    expect(await c.getUtxos(gift.address)).toHaveLength(0);
    expect(sumAmounts(await c.getUtxos(returnAddress))).toBeGreaterThan(0n);
  });

  it('resubmits the same saved gift split when its first broadcast failed', { timeout: 25_000 }, async () => {
    const c = chain = new DemoChain(FAST);
    const network = 'gift-split-reload';
    const newGame = () => new Game({ chain: c, storageNetwork: network, fund: (address, amount) => c.fund(address, amount) });
    const giver = newGame();
    await giver.boot();
    giver.goToReturnAddress(true);
    await giver.confirmReturnAddress(giver.returnAddressDraft, 'Giver');
    let firstTxId: string | undefined;
    const broadcast = vi.spyOn(c, 'submit').mockImplementationOnce(async (tx) => {
      firstTxId = tx.id;
      throw new Error('RPC disconnected before accepting the split');
    });
    giver.demoDeposit();
    await until(() => firstTxId !== undefined, 5000, 'first broadcast attempted');
    const [stored] = await listStoredSessions(network);
    expect(stored?.pendingSplit).toMatchObject({ txId: firstTxId, signedTx: expect.any(String) });

    const resumed = newGame();
    await resumed.boot();
    await until(() => resumed.view.kind === 'giftCreated', 8000, 'saved split confirmed');
    expect(broadcast).toHaveBeenCalledTimes(2);
    expect(broadcast.mock.calls[1]?.[0].id).toBe(firstTxId);
    expect(await c.getUtxos(stored!.gift!.laneAddress!)).toHaveLength(LANE_COUNT);
  });

  it('lets a friend play one round from the link and sends the rest back to the giver', { timeout: 60_000 }, async () => {
    chain = new DemoChain(FAST);
    const c = chain;
    c.start();

    // Giver
    const giver = new Game({ chain: c, storageNetwork: 'gift-giver', fund: (address, sompi) => c.fund(address, sompi) });
    await giver.boot();
    giver.goToReturnAddress(true);
    const giverWallet = new SessionWallet(generatePrivateKeyHex()).address;
    await giver.confirmReturnAddress(giverWallet, 'Giver');
    expect(giver.view.kind).toBe('deposit');
    expect(giver.session?.gift).toBeDefined();
    giver.demoDeposit();
    await until(() => giver.view.kind === 'giftCreated', 15_000, 'gift set up');
    expect(giver.giftLink).toMatch(/#gift=/);
    const laneAddress = giver.openGifts[0]?.session.gift?.laneAddress ?? (await until(() => giver.openGifts.length > 0, 5000, 'open gift listed'), giver.openGifts[0]!.session.gift!.laneAddress!);
    const lanes = await c.getUtxos(laneAddress);
    expect(lanes).toHaveLength(LANE_COUNT);
    const funded = sumAmounts(lanes);
    expect(funded).toBeGreaterThan(DEPOSIT_SOMPI - 10_000_000n);
    // The deposit wallet is empty: everything went into the gift lanes
    expect(await c.getUtxos(giver.wallet?.address ?? '')).toHaveLength(0);

    // Friend
    const data = parseGiftFragment(new URL(giver.giftLink!).hash);
    expect(data).not.toBeNull();
    expect(data!.senderName).toBe('Giver');
    const friend = new Game({ chain: c, storageNetwork: 'gift-friend' });
    await friend.boot();
    await friend.openGift(data!);
    expect(friend.view.kind).toBe('gift');
    expect(friend.giftPlay?.state).toBe('ready');
    expect(friend.canPlayAnotherRound).toBe(true);
    // One round's budget per lane: the floor leaves GIFT_PULLS_PER_LANE pulls per lane
    const perLane = (lanes[0]!.amount - friend.giftPlay!.wallet.terms.floor) / friend.pullFee;
    expect(perLane).toBe(GIFT_PULLS_PER_LANE);

    const roundDone = friend.startRound('sprint');
    const hammer = setInterval(() => friend.round?.input(), 30);
    await roundDone;
    clearInterval(hammer);
    expect(friend.view.kind).toBe('result');
    expect(friend.lastResult!.score.counted).toBeGreaterThan(5);
    expect(friend.canPlayAnotherRound).toBe(false);

    await until(() => friend.giftPlay?.state === 'returned', 20_000, 'rest sent back');
    await sleep(200);
    expect(await c.getUtxos(laneAddress)).toHaveLength(0);
    const back = sumAmounts(await c.getUtxos(giverWallet));
    // The giver gets everything back except the round's fees and the returns
    expect(back).toBe(friend.giftPlay!.returned);
    expect(funded - back).toBeLessThan(BigInt(LANE_COUNT) * GIFT_PULLS_PER_LANE * friend.pullFee + 5_000_000n);

    // The link is used up now
    const again = new Game({ chain: c, storageNetwork: 'gift-friend-2' });
    await again.boot();
    await again.openGift(data!);
    expect(again.giftPlay?.state).toBe('empty');
  });

  it('lets a friend play Reflex from the link and sends the rest back to the giver', { timeout: 60_000 }, async () => {
    chain = new DemoChain(FAST);
    const c = chain;
    c.start();
    const giver = new Game({ chain: c, storageNetwork: 'gift-giver-reflex', fund: (address, sompi) => c.fund(address, sompi) });
    await giver.boot();
    giver.goToReturnAddress(true);
    const giverWallet = new SessionWallet(generatePrivateKeyHex()).address;
    await giver.confirmReturnAddress(giverWallet, 'Giver');
    giver.demoDeposit();
    await until(() => giver.view.kind === 'giftCreated', 15_000, 'gift set up');
    await until(() => giver.openGifts.length > 0, 5000, 'open gift listed');
    const laneAddress = giver.openGifts[0]!.session.gift!.laneAddress!;
    const funded = sumAmounts(await c.getUtxos(laneAddress));

    const friend = new Game({
      chain: c,
      storageNetwork: 'gift-friend-reflex',
      reflexTiming: { delayMs: [20, 40], maxWaitMs: 400, pauseMs: 15, skipAfterMs: 5, settleMs: 3000 },
    });
    await friend.boot();
    await friend.openGift(parseGiftFragment(new URL(giver.giftLink!).hash)!);
    expect(friend.giftPlay?.state).toBe('ready');
    // All four games are offered with a gift
    expect(giftView(friend)).toContain('data-mode="reflex"');
    expect(giftView(friend)).toContain('data-mode="blockhunt"');

    const done = friend.startReflex();
    const tapper = setInterval(() => {
      const r = friend.reflex;
      if (r?.phase === 'go') r.input(r.signalAt + 150);
    }, 5);
    await done;
    clearInterval(tapper);
    expect(friend.view.kind).toBe('reflexResult');
    expect(friend.lastReflex!.transactions).toBe(REFLEX_TRIES);
    expect(friend.lastReflex!.tries.every((t) => t.error === null)).toBe(true);
    // One round only: no "Play again", the gift goes back instead
    expect(friend.canPlayAnotherRound).toBe(false);
    expect(reflexResultView(friend)).not.toContain('data-action="reflex-start"');

    await until(() => friend.giftPlay?.state === 'returned', 20_000, 'rest sent back');
    await sleep(200);
    expect(await c.getUtxos(laneAddress)).toHaveLength(0);
    const back = sumAmounts(await c.getUtxos(giverWallet));
    expect(back).toBe(friend.giftPlay!.returned);
    // Ten taps cost far less than a round of the other games
    expect(funded - back).toBeLessThan(BigInt(REFLEX_TRIES) * friend.pullFee + 5_000_000n);
    expect(reflexResultView(friend)).toContain('went back to Giver');
  });

  it('lets the giver take an unplayed gift back', { timeout: 30_000 }, async () => {
    chain = new DemoChain(FAST);
    const c = chain;
    c.start();
    const giver = new Game({ chain: c, storageNetwork: 'gift-take-back', fund: (address, sompi) => c.fund(address, sompi) });
    await giver.boot();
    giver.goToReturnAddress(true);
    const giverWallet = new SessionWallet(generatePrivateKeyHex()).address;
    await giver.confirmReturnAddress(giverWallet, 'Giver');
    giver.demoDeposit();
    await until(() => giver.view.kind === 'giftCreated', 15_000, 'gift set up');
    await until(() => giver.openGifts.length === 1, 5000, 'open gift listed');
    const gift = giver.openGifts[0]!;
    const before = gift.balance!;
    await giver.takeBackGift(gift.session.id);
    await sleep(300);
    expect(await c.getUtxos(gift.session.gift!.laneAddress!)).toHaveLength(0);
    const back = sumAmounts(await c.getUtxos(giverWallet));
    expect(back).toBeGreaterThan(before - 5_000_000n);
    expect(giver.openGifts).toHaveLength(0);
  });
});
