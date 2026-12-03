// Flow of a session:
// player name + return address → deposit of 10 KAS → 9 lanes → rounds → result → payout.
// Security rules: ADR 0004 (return address), 0005 (key in the browser), 0014.
import { ChainWatcher, type Chain } from '../chain/chainWatcher';
import { CHAIN_DEPTH, COIN, DEPOSIT_SOMPI, IS_MAINNET, KEY_RETENTION_MS, LANE_COUNT, MIN_LANE_SOMPI, NETWORK } from '../config';
import { kaspa, loadSdk } from '../kaspa/sdk';
import {
  finalGiftTerms,
  giftLinkFragment,
  giftPlayerKeyHex,
  provisionalGiftTerms,
  storedGift,
  termsFromLink,
  termsFromStored,
  type GiftLinkData,
} from '../gift/gift';
import { GiftLaneWallet, buildGiftExpire, giftLaneScript } from '../gift/giftLane';
import { errorText, formatKas, shortAddress, sleep } from '../lib/format';
import { acquireTabLock } from '../lib/tabLock';
import { checkReturnAddress } from '../wallet/address';
import { connectKasWare, depositWithKasWare } from '../wallet/kasware';
import {
  createStoredSession,
  decryptPrivateKey,
  deleteStoredSession,
  listStoredSessions,
  openStore,
  requestPersistentStorage,
  updateStoredSession,
  type PayoutRecord,
  type StoredSession,
} from '../wallet/keyStore';
import { SessionWallet, generatePrivateKeyHex, sumAmounts, type Utxo } from '../wallet/sessionWallet';
import { scoreBlockHunt, type BlockHuntScore } from './blockHunt';
import { scoreGallery, type GalleryScore } from './gallery';
import { fetchRoundRank, newRoundRanking, reportMainnetRound, reportReflexRound, type RoundRankState } from './communityStats';
import { LanePool } from './lanes';
import { BLOCKHUNT_BOARD, GALLERY_BOARD, loadBoard, recordBoard, REFLEX_BOARD, TUG_BOARD, type BlockHuntEntry, type BoardEntry, type GalleryEntry, type ReflexEntry, type TugEntry } from './localBoard';
import { ReflexRound, type ReflexResult, type ReflexTiming } from './reflexRound';
import {
  claimLegacyBests,
  loadGalleryBest,
  loadPersonalBest,
  recordGalleryBest,
  recordSprint,
  type PersonalBest,
} from './personalBest';
import { checkPlayerName, loadLastName, saveLastName } from './playerName';
import { SprintRound, type SprintResult } from './sprintRound';

export type View =
  | { kind: 'boot'; text: string }
  | { kind: 'blocked'; title: string; text: string }
  | { kind: 'recovering'; text: string }
  | { kind: 'recoveryPending' }
  | { kind: 'home' }
  | { kind: 'returnAddress' }
  | { kind: 'deposit'; preparationFailed?: 'before-submit' | 'after-submit' }
  | { kind: 'preparing'; text: string }
  | { kind: 'ready' }
  | { kind: 'round' }
  | { kind: 'result' }
  | { kind: 'payout'; text: string }
  | { kind: 'done' }
  /** ADR 0040: the giver's gift is set up; the link is in `giftLink`. */
  | { kind: 'giftCreated' }
  /** ADR 0040: someone opened a gift link; see `giftPlay`. */
  | { kind: 'gift' }
  /** ADR 0041: a Reflex round is running; see `reflex`. */
  | { kind: 'reflex' }
  /** ADR 0041: the result of the last Reflex round; see `lastReflex`. */
  | { kind: 'reflexResult' };

/** A finished Reflex round with its place on this browser's leaderboard. */
export interface ReflexOutcome extends ReflexResult {
  playerName: string;
  /** DAA score when the round started, names the CSV file */
  startDaa: bigint;
  board: BoardOutcome<ReflexEntry>;
  leaderboardRank?: RoundRankState;
}

/** A gift link opened in this browser (ADR 0040). */
export interface GiftPlay {
  data: GiftLinkData;
  wallet: GiftLaneWallet;
  state: 'checking' | 'ready' | 'played' | 'returning' | 'returned' | 'empty' | 'expired' | 'error';
  balance: bigint;
  /** Sent back to the giver after the round */
  returned: bigint;
  error?: string;
}

/** A gift this browser funded, as listed on the home page. */
export interface OpenGift {
  session: StoredSession;
  link: string | null;
  balance: bigint | null;
  expired: boolean;
}

export interface Notice {
  tone: 'info' | 'ok' | 'error';
  text: string;
}

/** Tug of War against the personal best, or the Shooting Gallery (ADR 0020). Both use the same session and the same lanes. */
export type RoundMode = 'sprint' | 'gallery' | 'blockhunt';

/** A round's entry in the browser leaderboard and comparison with the name's personal best (ADR 0023) */
export interface BoardOutcome<T extends BoardEntry> {
  /** Place on the leaderboard (from 1), null if not among the best 10 or aborted */
  rank: number | null;
  isNewBest: boolean;
  /** This name's personal best before the round, null on the first one */
  previousBest: number | null;
  top: T[];
  /** the new entry, null if the round was aborted */
  entry: T | null;
}

export interface GalleryOutcome extends BoardOutcome<GalleryEntry> {
  score: GalleryScore;
}

export interface BlockHuntOutcome extends BoardOutcome<BlockHuntEntry> {
  score: BlockHuntScore;
}

export interface LastResult extends SprintResult {
  mode: RoundMode;
  /** Player name the round ran under */
  playerName: string;
  /** New personal best in this mode */
  isNewBest: boolean;
  /** The sprint's personal best before the round (the other side in a sprint) */
  previousBest: PersonalBest;
  /** Shooting Gallery only */
  gallery?: GalleryOutcome;
  /** Tug of War only */
  tug?: BoardOutcome<TugEntry>;
  /** Block Hunt only (ADR 0042) */
  hunt?: BlockHuntOutcome;
  leaderboardRank?: RoundRankState;
}

/** Below this number of possible pulls another round is not worth it. */
const MIN_PULLS_FOR_ROUND = 30;
const SPLIT_CHECK_MS = 24_000;
const SPLIT_POLL_MS = 1000;

interface PayoutOutcome {
  complete: boolean;
  record: PayoutRecord | null;
}

/**
 * Find the lanes of an already confirmed split in the UTXO set, even without a stored split transaction:
 * sessions from older versions did not store it. Without this the deposit would hang as "incomplete".
 */
export function findSplitLanes(utxos: readonly Utxo[]): Utxo[] | null {
  for (const txId of new Set(utxos.map((u) => u.txId))) {
    const lanes = confirmedSplitLanes(utxos, txId);
    if (lanes) return lanes;
  }
  return null;
}

function confirmedSplitLanes(utxos: readonly Utxo[], txId: string): Utxo[] | null {
  const lanes = utxos.filter((u) => u.txId === txId && u.index < LANE_COUNT && u.blockDaaScore > 0n);
  lanes.sort((a, b) => a.index - b.index);
  return lanes.length === LANE_COUNT && lanes.every((u, index) => u.index === index) ? lanes : null;
}

export interface GameOptions {
  chain?: Chain;
  /** Scope for stored sessions and personal best. Default: the network. The demo uses 'demo'. */
  storageNetwork?: string;
  /** Demo only: credits play money to the session wallet. */
  fund?: (address: string, sompi: bigint) => void;
  /** Tests only: shorter waits in a Reflex round */
  reflexTiming?: ReflexTiming;
}

export class Game {
  view: View = { kind: 'boot', text: 'Starting …' };
  readonly chain: Chain;
  /** true in the dev server's demo mode: simulated chain, play money */
  readonly demo: boolean;
  private readonly storageNetwork: string;
  private readonly fund: GameOptions['fund'];
  notice: Notice | null = null;
  /** Current player name (ADR 0023), empty until first entered */
  playerName = '';
  nameDraft = '';
  nameError = '';
  returnAddressDraft = '';
  addressError = '';
  session: StoredSession | null = null;
  wallet: SessionWallet | null = null;
  utxos: Utxo[] = [];
  balance = 0n;
  depositCheck: 'checking' | 'verified' | 'retrying' = 'checking';
  lanes: LanePool | null = null;
  pullFee = 0n;
  round: SprintRound | null = null;
  roundMode: RoundMode = 'sprint';
  lastResult: LastResult | null = null;
  lastPayout: PayoutRecord | null = null;
  best: PersonalBest;
  /** true while the lanes are being read fresh from the UTXO set after a round */
  settling = false;
  busy = false;
  /** The next session funds a gift instead of the player's own rounds (ADR 0040) */
  giftDraft = false;
  /** Shows "Gift a round" on the home page and during a session (ADR 0040; for everyone since 2026-12-03) */
  giftsEnabled = true;
  /** Shows the Reflex game in the game choice (ADR 0041) */
  reflexEnabled = true;
  /** Shows Block Hunt in the game choice (ADR 0042; for everyone since 2026-12-03) */
  blockHuntEnabled = true;
  reflex: ReflexRound | null = null;
  private readonly reflexTiming: ReflexTiming | undefined;
  lastReflex: ReflexOutcome | null = null;
  /** Link of the gift that was just set up */
  giftLink: string | null = null;
  /** A gift link being played in this browser */
  giftPlay: GiftPlay | null = null;
  /** Gifts this browser funded that are still open */
  openGifts: OpenGift[] = [];
  private playAfterGift: { session: StoredSession; playerName: string; result: LastResult | null } | null = null;
  /** A gift link that arrived before the start-up check finished */
  private pendingGift: GiftLinkData | null = null;
  private readonly listeners = new Set<() => void>();
  private offSessionUtxos: (() => void) | null = null;
  private depositPoll: ReturnType<typeof setInterval> | null = null;
  private refreshTimer: ReturnType<typeof setTimeout> | null = null;
  private balanceRequest: Promise<Utxo[]> | null = null;
  private settlePromise: Promise<void> = Promise.resolve();

  constructor(options: GameOptions = {}) {
    this.chain = options.chain ?? new ChainWatcher();
    this.storageNetwork = options.storageNetwork ?? NETWORK;
    this.fund = options.fund;
    this.reflexTiming = options.reflexTiming;
    this.demo = options.fund !== undefined;
    this.playerName = loadLastName();
    if (this.playerName) claimLegacyBests(this.playerName, this.storageNetwork);
    this.best = loadPersonalBest(this.playerName, this.storageNetwork);
  }

  subscribe(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  changed(): void {
    for (const cb of this.listeners) cb();
  }

  private show(view: View): void {
    this.view = view;
    this.changed();
  }

  private say(tone: Notice['tone'], text: string): void {
    this.notice = { tone, text };
    this.changed();
  }

  clearNotice(): void {
    this.notice = null;
    this.changed();
  }

  /** A session is running as long as there may be a balance in the session wallet. */
  get sessionOpen(): boolean {
    return this.session !== null && this.session.status !== 'closed';
  }

  get canGiftFromPlay(): boolean {
    return this.session?.status === 'active' && !this.round && !this.busy && !this.settling &&
      (this.view.kind === 'ready' || this.view.kind === 'result');
  }

  get returnsToPlay(): boolean {
    return this.playAfterGift !== null;
  }

  /** Shooting Gallery leaderboard in this browser, best first */
  galleryTop(): GalleryEntry[] {
    return loadBoard(GALLERY_BOARD, this.storageNetwork);
  }

  /** Tug of War leaderboard in this browser, best first */
  tugTop(): TugEntry[] {
    return loadBoard(TUG_BOARD, this.storageNetwork);
  }

  /** Shooting Gallery personal best for the current name */
  galleryBest(): number | null {
    return loadGalleryBest(this.playerName, this.storageNetwork);
  }

  /** Set the name: remember it, take over the old personal best without a name (first time only), reload the personal best. */
  private setPlayer(name: string): void {
    this.playerName = name;
    this.nameDraft = name;
    this.nameError = '';
    saveLastName(name);
    claimLegacyBests(name, this.storageNetwork);
    this.best = loadPersonalBest(name, this.storageNetwork);
  }

  /** ADR 0023: rename between rounds. New rounds run under the new name, old entries keep theirs. */
  async renamePlayer(input: string): Promise<boolean> {
    if (this.round) return false;
    this.nameDraft = input;
    const check = checkPlayerName(input);
    if (!check.ok) {
      this.nameError = check.reason;
      this.changed();
      return false;
    }
    this.setPlayer(check.name);
    if (this.session) this.session = await updateStoredSession(this.session.id, { playerName: check.name }).catch(() => this.session);
    this.changed();
    return true;
  }

  get canPlayAnotherRound(): boolean {
    if (this.giftPlay) return this.giftPlay.state === 'ready' && !!this.lanes && !this.busy && this.lanes.usable(this.pullFee) > 0;
    return !!this.lanes && !this.busy && !this.settling && this.lanes.remainingPulls(this.pullFee) >= MIN_PULLS_FOR_ROUND;
  }

  // ---------- Start ----------

  async boot(): Promise<void> {
    this.show({ kind: 'boot', text: 'Checking the browser …' });
    if (!(await acquireTabLock(this.demo ? 'blocktug-demo' : undefined))) {
      this.show({
        kind: 'blocked',
        title: 'KasGames is already open',
        text: 'KasGames is already running in another tab. A session may only run in one tab so nothing gets spent twice. Close the other tab and reload this page.',
      });
      return;
    }
    try {
      await openStore();
    } catch {
      this.show({
        kind: 'blocked',
        title: 'No persistent storage',
        text: 'This browser does not keep data here, for example in a private window. Without storage your balance would be lost if something goes wrong. Please open KasGames in a normal window.',
      });
      return;
    }
    this.show({ kind: 'boot', text: 'Loading the Kaspa SDK (about 4.5 MB) …' });
    try {
      await loadSdk();
    } catch (err) {
      this.show({ kind: 'blocked', title: 'Kaspa SDK did not load', text: `The WebAssembly module could not be loaded: ${errorText(err)}` });
      return;
    }
    this.chain.on('state', (state) => {
      if (this.view.kind === 'deposit') {
        if (state === 'connected') void this.refreshBalance();
        else this.depositCheck = 'retrying';
      } else if (this.view.kind === 'ready' && state === 'connected') {
        void this.refreshBalance();
      }
      this.changed();
    });
    this.chain.start();
    this.show({ kind: 'boot', text: 'Connecting to a public Kaspa node …' });
    while (!(await this.chain.waitForConnection(15_000))) {
      this.show({
        kind: 'boot',
        text: 'No connection to the Kaspa network yet. Check your internet. An ad or tracking blocker can block the connection to the nodes. KasGames keeps trying …',
      });
    }
    await this.recover();
    if (this.pendingGift && this.view.kind !== 'recoveryPending') {
      const gift = this.pendingGift;
      this.pendingGift = null;
      await this.openGift(gift);
    }
    void this.loadOpenGifts();
  }

  /**
   * Resume open sessions after a reload. Only resume a payout the player
   * requested, or return a late deposit sent to an already closed session.
   */
  private async recover(): Promise<void> {
    this.show({ kind: 'recovering', text: 'Checking earlier sessions …' });
    let sessions: StoredSession[] = [];
    try {
      sessions = await listStoredSessions(this.storageNetwork);
    } catch {
      this.show({ kind: 'recoveryPending' });
      return;
    }
    const recent = [...sessions].reverse();
    const active = recent.find((s) => s.status === 'active');
    const giftDeposit = active && recent.find((s) => s.status === 'deposit' && s.gift?.playSessionId === active.id);
    const resume = giftDeposit ?? active ?? recent.find((s) => s.status === 'deposit');
    if (giftDeposit && active) {
      this.playAfterGift = {
        session: active,
        playerName: active.playerName ?? this.playerName,
        result: this.playAfterGift?.session.id === active.id ? this.playAfterGift.result : null,
      };
    } else {
      this.playAfterGift = null;
    }
    let payoutPending = false;
    for (const s of sessions) {
      // Only the newest open session is resumed. Any other open session (from an older version or
      // an interrupted flow) is paid out as before, so its balance is never left behind (ADR 0005).
      if (s === resume || (giftDeposit && s === active)) continue;
      if (s.status === 'gift') {
        await this.checkOpenGift(s);
        continue;
      }
      if (s.status === 'closed' && s.payout && (!this.lastPayout || s.payout.at > this.lastPayout.at)) this.lastPayout = s.payout;
      let utxos: Utxo[];
      try {
        utxos = await this.chain.getUtxos(s.address);
      } catch {
        if (s.status !== 'closed') payoutPending = true;
        continue;
      }
      const balance = sumAmounts(utxos);
      if (balance > 0n || s.status === 'payout') {
        this.show({ kind: 'recovering', text: `Finishing a payout to ${shortAddress(s.returnAddress)} …` });
        const { complete, record } = await this.payoutStored(s, true);
        if (record) this.lastPayout = record;
        if (!complete && s.status !== 'closed') payoutPending = true;
      } else if (s.status !== 'closed') {
        await updateStoredSession(s.id, { status: 'closed', closedAt: Date.now() }).catch(() => undefined);
      } else if ((s.closedAt ?? s.createdAt) + KEY_RETENTION_MS < Date.now()) {
        await deleteStoredSession(s.id).catch(() => undefined);
      }
    }
    if (payoutPending && !resume) {
      this.show({ kind: 'recoveryPending' });
      return;
    }
    if (resume) {
      try {
        if (resume.playerName) this.setPlayer(resume.playerName);
        if (resume.status === 'active') {
          await this.resumePlay(resume);
          return;
        }
        await this.openSession(resume);
      } catch {
        this.show({ kind: 'recoveryPending' });
        return;
      }
      this.show({ kind: 'deposit' });
      void this.refreshBalance();
      return;
    }
    this.show({ kind: 'home' });
  }

  async retryRecovery(): Promise<void> {
    if (this.view.kind !== 'recoveryPending') return;
    this.notice = null;
    await this.recover();
    if (this.pendingGift && this.view.kind !== 'recoveryPending') {
      const gift = this.pendingGift;
      this.pendingGift = null;
      await this.openGift(gift);
    }
    void this.loadOpenGifts();
  }

  // ---------- Create a session ----------

  goToReturnAddress(gift = false): void {
    if (this.busy || this.round) return;
    if (this.sessionOpen) {
      if (!gift || !this.canGiftFromPlay || !this.session) return;
      this.playAfterGift = {
        session: this.session,
        playerName: this.playerName,
        result: this.view.kind === 'result' ? this.lastResult : null,
      };
      this.nameDraft = this.playerName;
      this.returnAddressDraft = this.session.returnAddress;
    }
    this.giftDraft = gift;
    if (!this.nameDraft) this.nameDraft = this.playerName;
    if (!this.returnAddressDraft && this.lastPayout) this.returnAddressDraft = this.lastPayout.to;
    // Demo: suggest a throwaway address; the play money never leaves the simulated chain
    if (!this.returnAddressDraft && this.demo) this.returnAddressDraft = new SessionWallet(generatePrivateKeyHex()).address;
    this.addressError = '';
    this.nameError = '';
    this.show({ kind: 'returnAddress' });
  }

  async goHome(): Promise<void> {
    if (this.busy || !['home', 'returnAddress', 'giftCreated', 'done'].includes(this.view.kind)) return;
    if (this.playAfterGift) {
      if (this.view.kind === 'returnAddress' || this.view.kind === 'giftCreated') await this.finishGiftFlow();
      return;
    }
    if (this.giftPlay && this.giftPlay.state !== 'returning' && !this.round) this.leaveGift();
    this.giftLink = null;
    this.show({ kind: 'home' });
  }

  /**
   * To the overview (logo at the top, "Choose game" in the result): with a running session the game choice, without
   * a session the start page. During a round or a deposit everything stays as it is.
   */
  goToOverview(): void {
    if (this.round || this.reflex || this.busy) return;
    if (this.playAfterGift && (this.view.kind === 'returnAddress' || this.view.kind === 'giftCreated')) {
      void this.goHome();
      return;
    }
    if (this.giftPlay) {
      if (this.view.kind === 'result' && this.giftPlay.state === 'ready') this.show({ kind: 'gift' });
      return;
    }
    if (this.sessionOpen) {
      if (this.lanes && (this.view.kind === 'result' || this.view.kind === 'reflexResult' || this.view.kind === 'ready')) this.show({ kind: 'ready' });
      return;
    }
    if (['done', 'returnAddress', 'home'].includes(this.view.kind)) this.show({ kind: 'home' });
  }

  async fillFromKasWare(): Promise<void> {
    const res = await connectKasWare();
    if (!res.ok) {
      this.addressError = res.reason;
      this.changed();
      return;
    }
    this.returnAddressDraft = res.value;
    this.addressError = '';
    this.changed();
  }

  /** ADR 0023: player name and return address on one screen, then the session is created. */
  async confirmReturnAddress(input: string, nameInput: string = this.nameDraft || this.playerName): Promise<void> {
    if (this.busy || this.view.kind !== 'returnAddress') return;
    this.returnAddressDraft = input;
    this.nameDraft = nameInput;
    const name = checkPlayerName(nameInput);
    const check = checkReturnAddress(input);
    this.nameError = name.ok ? '' : name.reason;
    this.addressError = check.ok ? '' : check.reason;
    if (!name.ok || !check.ok) {
      this.changed();
      return;
    }
    this.busy = true;
    try {
      const privateKeyHex = generatePrivateKeyHex();
      const wallet = new SessionWallet(privateKeyHex);
      const stored = await createStoredSession({
        privateKeyHex,
        address: wallet.address,
        returnAddress: check.address,
        network: this.storageNetwork,
        playerName: name.name,
        ...(this.giftDraft ? { gift: { playSessionId: this.playAfterGift?.session.id } } : {}),
      });
      void requestPersistentStorage();
      if (this.playAfterGift) await this.closeCurrentSession();
      this.setPlayer(name.name);
      await this.openSession(stored, wallet);
      this.show({ kind: 'deposit' });
      void this.refreshBalance();
    } catch (err) {
      this.addressError = `Could not create the session: ${errorText(err)}`;
      this.changed();
    } finally {
      this.busy = false;
    }
  }

  private async openSession(stored: StoredSession, wallet?: SessionWallet): Promise<SessionWallet> {
    const w = wallet ?? new SessionWallet(await decryptPrivateKey(stored));
    if (w.address !== stored.address) throw new Error('The stored key does not match the address.');
    this.session = stored;
    this.wallet = w;
    this.lanes = null;
    this.lastResult = null;
    this.utxos = [];
    this.balance = 0n;
    this.depositCheck = 'checking';
    this.balanceRequest = null;
    this.offSessionUtxos?.();
    this.offSessionUtxos = this.chain.on('utxos', () => this.scheduleRefresh());
    await this.chain.watch(w.address);
    if (this.depositPoll) clearInterval(this.depositPoll);
    // Fallback in case a UTXO notification gets lost
    this.depositPoll = setInterval(() => {
      if (this.view.kind === 'deposit') void this.refreshBalance();
    }, 5000);
    return w;
  }

  private async resumePlay(session: StoredSession, result: LastResult | null = null): Promise<void> {
    if (this.session?.id !== session.id || !this.wallet || !this.lanes) {
      const wallet = await this.openSession(session);
      const [utxos, feeRate] = await Promise.all([this.chain.getUtxos(session.address), this.chain.feeRate()]);
      this.pullFee = wallet.pullFee(feeRate);
      this.restoreLanes(utxos);
    }
    this.lastResult = result;
    this.show({ kind: result ? 'result' : 'ready' });
  }

  private async finishGiftFlow(): Promise<void> {
    const play = this.playAfterGift;
    this.giftDraft = false;
    this.giftLink = null;
    if (!play) {
      this.show({ kind: 'home' });
      return;
    }
    this.playAfterGift = null;
    this.returnAddressDraft = play.session.returnAddress;
    this.setPlayer(play.playerName);
    this.show({ kind: 'recovering', text: 'Resuming your game …' });
    try {
      await this.resumePlay(play.session, play.result);
    } catch {
      this.show({ kind: 'recoveryPending' });
    }
  }

  private scheduleRefresh(): void {
    if (this.refreshTimer) clearTimeout(this.refreshTimer);
    this.refreshTimer = setTimeout(() => void this.refreshBalance(), 600);
  }

  async refreshBalance({ prepare = true } = {}): Promise<boolean> {
    const wallet = this.wallet;
    if (!wallet || this.chain.state !== 'connected') return false;
    const request = this.balanceRequest ??= this.chain.getUtxos(wallet.address);
    try {
      const utxos = await request;
      if (this.wallet !== wallet) return false;
      if (this.balanceRequest === request) this.balanceRequest = null;
      this.depositCheck = this.chain.state === 'connected' ? 'verified' : 'retrying';
      if (this.view.kind === 'ready' && !this.busy && !this.settling) {
        this.restoreLanes(utxos);
      } else {
        this.utxos = utxos;
        this.balance = sumAmounts(utxos);
      }
      this.changed();
      if (prepare && this.depositCheck === 'verified' && this.view.kind === 'deposit' && !this.busy) {
        const pending = this.session?.pendingSplit;
        const needsSetup = !this.view.preparationFailed && this.balance >= DEPOSIT_SOMPI;
        const canCheckPending = pending && (!this.view.preparationFailed || confirmedSplitLanes(utxos, pending.txId));
        const alreadySplit = !pending && findSplitLanes(utxos) !== null;
        if (this.session?.gift) {
          if (!this.view.preparationFailed && (pending || needsSetup)) await this.prepareGift();
        } else if (canCheckPending || alreadySplit || (!pending && needsSetup)) await this.prepareLanes();
      }
      return true;
    } catch (err) {
      if (this.wallet === wallet && this.depositCheck !== 'retrying') {
        this.depositCheck = 'retrying';
        this.changed();
      }
      console.warn('[blocktug] Guthaben', err);
      return false;
    } finally {
      if (this.balanceRequest === request) this.balanceRequest = null;
    }
  }

  async retryPreparation(): Promise<void> {
    if (this.view.kind !== 'deposit' || !this.view.preparationFailed || this.chain.state !== 'connected') return;
    if (this.session?.gift) await this.prepareGift();
    else await this.prepareLanes();
  }

  async depositViaKasWare(): Promise<void> {
    if (!this.wallet || this.depositCheck !== 'verified' || this.chain.state !== 'connected') return;
    const missing = DEPOSIT_SOMPI - this.balance;
    if (missing <= 0n) return;
    const res = await depositWithKasWare(this.wallet.address, missing);
    if (!res.ok) this.say('error', res.reason);
    else this.say('info', 'KasWare sent the deposit. As soon as the network accepts it, the game continues.');
  }

  /** Demo only: deposits the missing amount as play money. */
  demoDeposit(): void {
    if (!this.fund || !this.wallet) return;
    const missing = DEPOSIT_SOMPI - this.balance;
    if (missing > 0n) this.fund(this.wallet.address, missing);
  }

  // ---------- Lanes ----------

  /** ADR 0013: split the deposit into 9 lanes, a surplus of 1 KAS or more goes back right away (ADR 0014). */
  private async prepareLanes(): Promise<void> {
    const wallet = this.wallet;
    if (!wallet || !this.session || this.busy) return;
    this.busy = true;
    this.notice = null;
    try {
      let pending = this.session.pendingSplit;
      const found = pending ? null : findSplitLanes(this.utxos);
      if (!pending && found) {
        // Already split (older version or interrupted before storing): adopt these lanes, do not split again
        const feeRate = await this.chain.feeRate();
        pending = { txId: found[0]!.txId, pullFee: wallet.pullFee(feeRate).toString(), refund: '0' };
        this.session = await updateStoredSession(this.session.id, { pendingSplit: pending });
      }
      if (!pending) {
        this.show({ kind: 'preparing', text: 'Deposit received. Preparing your game …' });
        const [feeRate, utxos] = await Promise.all([this.chain.feeRate(), this.chain.getUtxos(wallet.address)]);
        const split = wallet.buildSplit(utxos, this.session.returnAddress, feeRate);
        pending = { txId: split.tx.id, pullFee: wallet.pullFee(feeRate).toString(), refund: split.refund.toString() };
        this.session = await updateStoredSession(this.session.id, { pendingSplit: pending });
        // An RPC error can arrive after the node accepted the transaction. Confirm from the wallet instead.
        void this.chain.submit(split.tx).catch(() => undefined);
      }
      this.show({ kind: 'preparing', text: 'Waiting for Kaspa to confirm your game setup …' });
      const deadline = performance.now() + SPLIT_CHECK_MS;
      let lanes = confirmedSplitLanes(this.utxos, pending.txId);
      while (!lanes && performance.now() < deadline) {
        if (await this.refreshBalance({ prepare: false })) lanes = confirmedSplitLanes(this.utxos, pending.txId);
        if (!lanes) await sleep(SPLIT_POLL_MS);
      }
      if (!lanes) throw new Error('The network has not confirmed the game setup yet.');
      const pullFee = wallet.pullFee(await this.chain.feeRate());
      const before = this.session;
      const active = { status: 'active' as const, pendingSplit: undefined };
      this.session = await updateStoredSession(before.id, active).catch((err: unknown) => {
        console.warn('[kasgames] session status not saved', err);
        return { ...before, ...active };
      });
      this.lanes = new LanePool(lanes, CHAIN_DEPTH);
      this.pullFee = pullFee;
      const refund = BigInt(pending.refund);
      if (refund > 0n) {
        this.say('ok', `The extra ${formatKas(refund)} ${COIN} went back to ${shortAddress(this.session.returnAddress)}.`);
      } else {
        this.notice = null;
      }
      this.show({ kind: 'ready' });
      this.scheduleRefresh();
    } catch (err) {
      console.warn('[kasgames] Game setup failed', errorText(err));
      this.show({ kind: 'deposit', preparationFailed: this.session?.pendingSplit ? 'after-submit' : 'before-submit' });
    } finally {
      this.busy = false;
      if (this.view.kind === 'deposit') this.changed();
    }
  }

  private restoreLanes(utxos: Utxo[]): void {
    const min = this.giftPlay ? this.giftPlay.wallet.terms.floor : MIN_LANE_SOMPI;
    const lanes = utxos.filter((u) => u.amount - this.pullFee >= min);
    this.lanes = new LanePool(lanes, CHAIN_DEPTH, min);
    this.utxos = utxos;
    this.balance = sumAmounts(utxos);
  }

  /**
   * After a round: wait until the pulls are accepted, then read the lanes fresh from the UTXO set.
   * That way the next round is guaranteed to start from valid outputs, even if a lane had an error.
   */
  private async settleLanes(round: SprintRound): Promise<void> {
    const address = this.giftPlay?.wallet.address ?? this.wallet?.address;
    if (!address || !this.lanes) return;
    this.settling = true;
    this.changed();
    try {
      const expected = this.lanes.lanes.filter((l) => !l.dead).map((l) => `${l.tip.txId}:${l.tip.index}`);
      const deadline = performance.now() + 20_000;
      let utxos: Utxo[] = [];
      for (;;) {
        await Promise.all(this.lanes.lanes.map((l) => l.queue));
        utxos = await this.chain.getUtxos(address);
        const have = new Set(utxos.map((u) => `${u.txId}:${u.index}`));
        const pending = round.pulls.some((p) => !p.error && p.blockDaa === undefined);
        if ((expected.every((k) => have.has(k)) && !pending) || performance.now() > deadline) break;
        await sleep(1000);
      }
      this.restoreLanes(utxos);
    } catch (err) {
      this.say('error', `Could not read the lanes: ${errorText(err)}`);
    } finally {
      this.settling = false;
      this.changed();
    }
  }

  // ---------- Round ----------

  async startRound(mode: RoundMode = this.roundMode): Promise<void> {
    const builder = this.giftPlay?.wallet ?? this.wallet;
    if (!builder || !this.lanes || this.round || this.busy || this.playAfterGift) return;
    this.roundMode = mode;
    await this.settlePromise;
    if (!this.canPlayAnotherRound) {
      this.say('info', 'The balance is too low for another round. End the session and the rest goes back to you.');
      return;
    }
    this.notice = null;
    const name = this.playerName;
    const net = this.storageNetwork;
    if (this.giftPlay) this.giftPlay.state = 'played';
    const ranked = IS_MAINNET && !this.demo;
    const ranking = ranked ? newRoundRanking(mode, name || 'Guest') : undefined;
    const round = new SprintRound(this.chain, builder, this.lanes, this.pullFee, ranking?.commitment);
    this.round = round;
    this.show({ kind: 'round' });
    const result = await round.done;
    if (mode === 'blockhunt') {
      const score = scoreBlockHunt(result.pulls, result.window);
      const previousBest = this.blockHuntBest(name);
      let hunt: BlockHuntOutcome;
      if (result.interrupted || score.points <= 0) {
        hunt = { rank: null, isNewBest: false, previousBest, top: this.blockHuntTop(), entry: null, score };
      } else {
        const entry: BlockHuntEntry = { name, points: score.points, hits: score.hits, golden: score.golden, at: Date.now() };
        const recorded = recordBoard(BLOCKHUNT_BOARD, entry, net);
        hunt = { ...recorded, isNewBest: previousBest === null || score.points > previousBest, previousBest, entry, score };
      }
      this.lastResult = { ...result, mode, playerName: name, isNewBest: hunt.isNewBest, previousBest: this.best, hunt };
    } else if (mode === 'gallery') {
      const score = scoreGallery(result.pulls, result.window);
      let outcome: GalleryOutcome;
      // Aborted rounds and rounds without points do not go onto the leaderboard
      if (result.interrupted || score.points <= 0) {
        outcome = { rank: null, isNewBest: false, previousBest: loadGalleryBest(name, net), top: this.galleryTop(), entry: null, score };
      } else {
        const entry: GalleryEntry = { name, points: score.points, hits: score.hits, shots: score.shots, accuracy: score.accuracy, at: Date.now() };
        const best = recordGalleryBest(score.points, name, net);
        outcome = { ...recordBoard(GALLERY_BOARD, entry, net), ...best, entry, score };
      }
      this.lastResult = { ...result, mode, playerName: name, isNewBest: outcome.isNewBest, previousBest: this.best, gallery: outcome };
    } else {
      const pulls = result.score.counted;
      let tug: BoardOutcome<TugEntry>;
      let previous = this.best;
      let isNewBest = false;
      if (result.interrupted || pulls <= 0) {
        tug = { rank: null, isNewBest: false, previousBest: this.best.own ? this.best.pulls : null, top: this.tugTop(), entry: null };
      } else {
        ({ isNewBest, previous } = recordSprint(pulls, name, net));
        const entry: TugEntry = { name, pulls, at: Date.now() };
        tug = { ...recordBoard(TUG_BOARD, entry, net), isNewBest, previousBest: previous.own ? previous.pulls : null, entry };
      }
      this.best = loadPersonalBest(name, net);
      this.lastResult = { ...result, mode, playerName: name, isNewBest, previousBest: previous, tug };
    }
    const rankRequest = ranked ? reportMainnetRound(this.lastResult, builder.address, ranking) : undefined;
    if (rankRequest) {
      this.lastResult.leaderboardRank = 'checking';
      void this.updateRoundRank(this.lastResult, rankRequest);
    }
    this.round = null;
    this.settlePromise = this.settleLanes(round);
    // A gift plays one round; then everything left goes back to the giver (ADR 0040)
    if (this.giftPlay) this.settlePromise = this.settlePromise.then(() => this.returnGift());
    this.show({ kind: 'result' });
  }

  private async updateRoundRank(result: LastResult | ReflexOutcome, request: Parameters<typeof fetchRoundRank>[0]): Promise<void> {
    const isCurrent = () => this.lastReflex === result || this.lastResult === result || this.playAfterGift?.result === result;
    const fastUntil = Date.now() + 30_000;
    const deadline = Date.now() + 300_000;
    do {
      const rank = await fetchRoundRank(request);
      if (!isCurrent()) return;
      if (rank) {
        const previous = result.leaderboardRank;
        if (typeof previous !== 'object' || previous.rank !== rank.rank || previous.score !== rank.score || previous.verified !== rank.verified) {
          result.leaderboardRank = rank;
          this.changed();
        }
        if (rank.verified) return;
      }
      await sleep(Date.now() < fastUntil ? 2500 : 10_000);
    } while (Date.now() < deadline && isCurrent());
    if (isCurrent() && result.leaderboardRank === 'checking') {
      result.leaderboardRank = 'unavailable';
      this.changed();
    }
  }

  // ---------- Reflex (ADR 0041) ----------

  /** Block Hunt leaderboard in this browser, best first (ADR 0042) */
  blockHuntTop(): BlockHuntEntry[] {
    return loadBoard(BLOCKHUNT_BOARD, this.storageNetwork);
  }

  /** Block Hunt personal best of a name in this browser, null without a round */
  blockHuntBest(name = this.playerName): number | null {
    const own = this.blockHuntTop().filter((e) => e.name === name).map((e) => e.points);
    return own.length ? Math.max(...own) : null;
  }

  reflexTop(): ReflexEntry[] {
    return loadBoard(REFLEX_BOARD, this.storageNetwork);
  }

  /** This name's best average so far, null before the first round. */
  reflexBest(name = this.playerName): number | null {
    const own = this.reflexTop().filter((e) => e.name === name).map((e) => e.avgMs);
    return own.length ? Math.min(...own) : null;
  }

  async startReflex(): Promise<void> {
    // A gift link plays from the gift lanes, like the other games (ADR 0040, 0041)
    const builder = this.giftPlay?.wallet ?? this.wallet;
    if (!builder || !this.lanes || this.round || this.reflex || this.busy || this.playAfterGift) return;
    await this.settlePromise;
    if (!this.canPlayAnotherRound) {
      this.say('info', 'The balance is too low for another round. End the session and the rest goes back to you.');
      return;
    }
    this.notice = null;
    const name = this.playerName;
    const net = this.storageNetwork;
    // Ranked on Mainnet like the other games (ADR 0041): the taps commit to the nickname
    const ranking = IS_MAINNET && !this.demo ? newRoundRanking('reflex', name || 'Guest') : undefined;
    if (this.giftPlay) this.giftPlay.state = 'played';
    const startDaa = this.chain.daa;
    const reflex = new ReflexRound(this.chain, builder, this.lanes, this.pullFee, Math.random, this.reflexTiming, ranking?.commitment);
    this.reflex = reflex;
    this.show({ kind: 'reflex' });
    const result = await reflex.done;
    const rankRequest = !this.demo ? reportReflexRound(result, startDaa, builder.address, ranking) : undefined;
    const previousBest = this.reflexBest(name);
    const valid = result.tries.some((t) => t.reactionMs !== null);
    let board: BoardOutcome<ReflexEntry>;
    if (valid) {
      const entry: ReflexEntry = { name, avgMs: result.avgMs, bestMs: result.bestMs ?? result.avgMs, at: Date.now() };
      const recorded = recordBoard(REFLEX_BOARD, entry, net);
      board = { ...recorded, isNewBest: previousBest === null || result.avgMs < previousBest, previousBest, entry };
    } else {
      board = { rank: null, isNewBest: false, previousBest, top: this.reflexTop(), entry: null };
    }
    this.lastReflex = { ...result, playerName: name, startDaa, board };
    if (rankRequest) {
      this.lastReflex.leaderboardRank = 'checking';
      void this.updateRoundRank(this.lastReflex, rankRequest);
    }
    this.reflex = null;
    this.settlePromise = this.settleAfterReflex();
    // A gift plays one round; then everything left goes back to the giver (ADR 0040)
    if (this.giftPlay) this.settlePromise = this.settlePromise.then(() => this.returnGift());
    this.show({ kind: 'reflexResult' });
  }

  /** After a Reflex round: read the lanes fresh once the last taps are in the UTXO set. */
  private async settleAfterReflex(): Promise<void> {
    const address = this.giftPlay?.wallet.address ?? this.wallet?.address;
    if (!address || !this.lanes) return;
    this.settling = true;
    this.changed();
    try {
      const expected = this.lanes.lanes.map((l) => `${l.tip.txId}:${l.tip.index}`);
      const deadline = performance.now() + 15_000;
      let utxos: Utxo[] = [];
      for (;;) {
        utxos = await this.chain.getUtxos(address);
        const have = new Set(utxos.map((u) => `${u.txId}:${u.index}`));
        if (expected.every((k) => have.has(k)) || performance.now() > deadline) break;
        await sleep(1000);
      }
      this.restoreLanes(utxos);
    } catch (err) {
      this.say('error', `Could not read the lanes: ${errorText(err)}`);
    } finally {
      this.settling = false;
      this.changed();
    }
  }

  // ---------- Gifts (ADR 0040) ----------

  /** Giver: after the deposit, split it into gift lanes instead of the session's own lanes. */
  private async prepareGift(): Promise<void> {
    const wallet = this.wallet;
    const session = this.session;
    if (!wallet || !session?.gift || this.busy) return;
    this.busy = true;
    this.notice = null;
    try {
      let pending = session.pendingSplit;
      let gift = session.gift;
      const player = new kaspa.PrivateKey(giftPlayerKeyHex(await decryptPrivateKey(session)));
      try {
        if (!pending || !gift.laneAddress) {
          this.show({ kind: 'preparing', text: 'Deposit received. Setting up the gift …' });
          const [feeRate, utxos] = await Promise.all([this.chain.feeRate(), this.chain.getUtxos(wallet.address)]);
          const provisional = provisionalGiftTerms(player, session.returnAddress, this.chain.daa);
          // The floor depends on the lane amount, the address on the floor. Both scripts have the same size,
          // so a first split to the provisional address gives the final lane amount.
          const probe = wallet.buildSplit(utxos, session.returnAddress, feeRate, giftLaneScript(provisional).address);
          const laneAmount = probe.lanes[0]!.amount;
          probe.tx.free();
          const terms = finalGiftTerms(provisional, player, laneAmount);
          const lane = giftLaneScript(terms);
          const split = wallet.buildSplit(utxos, session.returnAddress, feeRate, lane.address);
          if (split.lanes[0]!.amount !== laneAmount) throw new Error('The gift lanes changed while setting up.');
          gift = { ...gift, ...storedGift(terms, lane.address, this.playerName) };
          pending = { txId: split.tx.id, pullFee: '0', refund: split.refund.toString(), signedTx: split.tx.serializeToSafeJSON() };
          this.session = await updateStoredSession(session.id, { gift, pendingSplit: pending });
          // An RPC error can arrive after the node accepted the transaction. Confirm from the lanes instead.
          void this.chain.submit(split.tx).catch(() => undefined);
        } else if (pending.signedTx) {
          const tx = kaspa.Transaction.deserializeFromSafeJSON(pending.signedTx);
          if (tx.id !== pending.txId) throw new Error('The saved gift transaction does not match the deposit.');
          void this.chain.submit(tx).catch(() => undefined);
        }
        this.show({ kind: 'preparing', text: 'Waiting for Kaspa to confirm the gift …' });
        const deadline = performance.now() + SPLIT_CHECK_MS * 2;
        let ready = false;
        while (!ready && performance.now() < deadline) {
          const coins = await this.chain.getUtxos(gift.laneAddress!).catch(() => [] as Utxo[]);
          ready = coins.filter((c) => c.txId === pending!.txId).length === LANE_COUNT;
          if (!ready) await sleep(SPLIT_POLL_MS);
        }
        if (!ready) throw new Error('The network has not confirmed the gift yet.');
        const done = await updateStoredSession(session.id, { status: 'gift', pendingSplit: undefined });
        const refund = BigInt(pending.refund);
        if (refund > 0n) this.say('ok', `The extra ${formatKas(refund)} ${COIN} went back to ${shortAddress(session.returnAddress)}.`);
        this.giftLink = this.giftUrl(done, player);
        await this.closeCurrentSession();
        this.show({ kind: 'giftCreated' });
        void this.loadOpenGifts();
      } finally {
        player.free();
      }
    } catch (err) {
      console.warn('[kasgames] Gift setup failed', errorText(err));
      this.show({ kind: 'deposit', preparationFailed: this.session?.pendingSplit ? 'after-submit' : 'before-submit' });
    } finally {
      this.busy = false;
      if (this.view.kind === 'deposit') this.changed();
    }
  }

  private giftUrl(session: StoredSession, player: InstanceType<typeof kaspa.PrivateKey>): string | null {
    const gift = session.gift;
    if (!gift?.laneAddress || !gift.floor || !gift.maxPullFee || !gift.maxReturnFee || !gift.deadline) return null;
    const fragment = giftLinkFragment({
      playerKeyHex: player.toString(),
      senderAddress: session.returnAddress,
      senderName: gift.senderName ?? '',
      floor: BigInt(gift.floor),
      maxPullFee: BigInt(gift.maxPullFee),
      maxReturnFee: BigInt(gift.maxReturnFee),
      deadline: BigInt(gift.deadline),
    });
    const base = typeof location === 'undefined' ? 'https://kasgames.kaspalinks.com/' : `${location.origin}${location.pathname}`;
    return base + fragment;
  }

  /** Giver: rebuild the link of a gift funded in this browser. */
  async giftLinkOf(session: StoredSession): Promise<string | null> {
    const player = new kaspa.PrivateKey(giftPlayerKeyHex(await decryptPrivateKey(session)));
    try {
      return this.giftUrl(session, player);
    } finally {
      player.free();
    }
  }

  /** Giver, at start-up: an open gift past its deadline goes back without a key; an empty one is closed. */
  private async checkOpenGift(s: StoredSession): Promise<void> {
    const gift = s.gift;
    if (!gift?.laneAddress || !gift.deadline) return;
    let coins: Utxo[];
    try {
      coins = await this.chain.getUtxos(gift.laneAddress);
    } catch {
      return;
    }
    if (!coins.length) {
      await updateStoredSession(s.id, { status: 'closed', closedAt: Date.now() }).catch(() => undefined);
      return;
    }
    if (this.chain.daa >= BigInt(gift.deadline)) {
      try {
        const player = new kaspa.PrivateKey(giftPlayerKeyHex(await decryptPrivateKey(s)));
        const terms = termsFromStored(gift, player, s.returnAddress);
        player.free();
        const feeRate = await this.chain.feeRate();
        for (const coin of coins) await this.chain.submit(buildGiftExpire(terms, coin, feeRate)).catch(() => undefined);
      } catch (err) {
        console.warn('[kasgames] Returning an expired gift failed', errorText(err));
      }
    }
  }

  /** Giver: the gifts this browser funded that still hold coins. */
  async loadOpenGifts(): Promise<void> {
    let sessions: StoredSession[];
    try {
      sessions = await listStoredSessions(this.storageNetwork);
    } catch {
      return;
    }
    const open: OpenGift[] = [];
    for (const s of sessions.filter((x) => x.status === 'gift' && x.gift?.laneAddress)) {
      const coins = await this.chain.getUtxos(s.gift!.laneAddress!).catch(() => null);
      open.push({
        session: s,
        link: await this.giftLinkOf(s).catch(() => null),
        balance: coins ? sumAmounts(coins) : null,
        expired: this.chain.daa >= BigInt(s.gift!.deadline ?? '0'),
      });
    }
    this.openGifts = open;
    this.changed();
  }

  /** Giver: take a gift back before the friend plays it (signed give-back, works any time). */
  async takeBackGift(sessionId: string): Promise<void> {
    const s = this.openGifts.find((g) => g.session.id === sessionId)?.session;
    if (!s?.gift?.laneAddress || this.busy) return;
    this.busy = true;
    this.changed();
    try {
      const player = new kaspa.PrivateKey(giftPlayerKeyHex(await decryptPrivateKey(s)));
      const wallet = new GiftLaneWallet(player, termsFromStored(s.gift, player, s.returnAddress));
      const [coins, feeRate] = await Promise.all([this.chain.getUtxos(s.gift.laneAddress), this.chain.feeRate()]);
      let sent = 0n;
      for (const coin of coins) {
        const tx = wallet.buildGiveBack(coin, feeRate);
        sent += BigInt((JSON.parse(tx.serializeToSafeJSON()) as { outputs: { value: string }[] }).outputs[0]!.value);
        await this.chain.submit(tx);
      }
      if (sent > 0n) this.say('ok', `${formatKas(sent)} ${COIN} are on their way back to ${shortAddress(s.returnAddress)}.`);
      await updateStoredSession(s.id, { status: 'closed', closedAt: Date.now() }).catch(() => undefined);
      await this.loadOpenGifts();
    } catch (err) {
      this.say('error', `Could not take the gift back: ${errorText(err)}`);
    } finally {
      this.busy = false;
      this.changed();
    }
  }

  /** Friend: the name for the gift round's leaderboard entry. Empty keeps the current name or "Guest". */
  setGiftPlayerName(input: string): boolean {
    const text = input.trim();
    if (!text) {
      if (!this.playerName) this.setPlayer('Guest');
      this.nameError = '';
      return true;
    }
    const name = checkPlayerName(text);
    this.nameError = name.ok ? '' : name.reason;
    if (!name.ok) {
      this.changed();
      return false;
    }
    this.setPlayer(name.name);
    return true;
  }

  /** Friend: a gift link was opened. Waits for the start-up check when it arrives early. */
  async openGift(data: GiftLinkData): Promise<void> {
    if (this.view.kind === 'boot' || this.view.kind === 'recovering') {
      this.pendingGift = data;
      return;
    }
    if (this.sessionOpen) {
      this.say('info', 'Finish your own session first, then open the gift link again.');
      return;
    }
    const player = new kaspa.PrivateKey(data.playerKeyHex);
    const wallet = new GiftLaneWallet(player, termsFromLink(data, player));
    const play: GiftPlay = { data, wallet, state: 'checking', balance: 0n, returned: 0n };
    this.giftPlay = play;
    this.show({ kind: 'gift' });
    try {
      const [coins, feeRate] = await Promise.all([this.chain.getUtxos(wallet.address), this.chain.feeRate()]);
      play.balance = sumAmounts(coins);
      if (!coins.length) {
        play.state = 'empty';
      } else if (this.chain.daa >= data.deadline) {
        play.state = 'expired';
        // Anyone may send an expired gift back; doing it here helps the giver.
        for (const coin of coins) await this.chain.submit(buildGiftExpire(wallet.terms, coin, feeRate)).catch(() => undefined);
      } else {
        this.pullFee = wallet.pullFee(feeRate);
        this.restoreLanes(coins);
        await this.chain.watch(wallet.address);
        play.state = this.lanes && this.lanes.usable(this.pullFee) > 0 ? 'ready' : 'empty';
      }
    } catch (err) {
      play.state = 'error';
      play.error = errorText(err);
    }
    this.changed();
  }

  /** Friend, after the round: everything left goes back to the giver. */
  private async returnGift(): Promise<void> {
    const play = this.giftPlay;
    if (!play) return;
    play.state = 'returning';
    this.changed();
    try {
      const [coins, feeRate] = await Promise.all([this.chain.getUtxos(play.wallet.address), this.chain.feeRate()]);
      for (const coin of coins) {
        const tx = play.wallet.buildGiveBack(coin, feeRate);
        const value = BigInt((JSON.parse(tx.serializeToSafeJSON()) as { outputs: { value: string }[] }).outputs[0]!.value);
        await this.chain.submit(tx);
        play.returned += value;
      }
      play.state = 'returned';
    } catch (err) {
      play.state = 'error';
      play.error = `The rest could not be sent back yet: ${errorText(err)}. It goes back by itself after the gift's deadline.`;
    }
    this.lanes = null;
    this.changed();
  }

  private leaveGift(): void {
    const play = this.giftPlay;
    if (!play) return;
    void this.chain.unwatch(play.wallet.address).catch(() => undefined);
    this.giftPlay = null;
    this.lanes = null;
    this.lastResult = null;
  }

  // ---------- Payout ----------

  /** "End session": everything to the return address (ADR 0004). */
  async endSession(): Promise<void> {
    if (!this.session || this.busy || (this.playAfterGift && !this.session.gift) ||
      (this.session.gift && this.session.pendingSplit)) return;
    this.busy = true;
    try {
      this.round?.abort();
      await this.settlePromise;
      try {
        // Write the player's choice before signing, so a reload can finish it.
        this.session = await updateStoredSession(this.session.id, { status: 'payout' });
      } catch {
        this.say('error', 'Could not save the payout request. Try again.');
        return;
      }
      this.show({ kind: 'payout', text: `Paying out your balance to ${shortAddress(this.session.returnAddress)} …` });
      const { complete, record } = await this.payoutStored(this.session, false);
      if (record) this.lastPayout = record;
      await this.closeCurrentSession();
      if (complete && this.playAfterGift) await this.finishGiftFlow();
      else this.show({ kind: !complete ? 'recoveryPending' : record ? 'done' : 'home' });
    } finally {
      this.busy = false;
    }
  }

  /** Cancel the deposit: whatever has already arrived goes back. */
  async cancelDeposit(): Promise<void> {
    if (!this.session || this.busy || (this.session.gift && this.session.pendingSplit)) return;
    this.busy = true;
    this.changed();
    try {
      if (!(await this.refreshBalance({ prepare: false })) || this.depositCheck !== 'verified') {
        this.say('error', 'Could not check the session balance. Try again when the connection is back.');
        return;
      }
      if (this.balance === 0n) {
        try {
          await updateStoredSession(this.session.id, { status: 'closed', closedAt: Date.now() });
        } catch {
          this.say('error', 'Could not save the cancellation. Try again.');
          return;
        }
        await this.closeCurrentSession();
        await this.finishGiftFlow();
        return;
      }
    } finally {
      this.busy = false;
      this.changed();
    }
    await this.endSession();
  }

  private async closeCurrentSession(): Promise<void> {
    if (this.depositPoll) clearInterval(this.depositPoll);
    this.depositPoll = null;
    if (this.refreshTimer) clearTimeout(this.refreshTimer);
    this.refreshTimer = null;
    this.offSessionUtxos?.();
    this.offSessionUtxos = null;
    if (this.wallet) await this.chain.unwatch(this.wallet.address);
    this.session = null;
    this.wallet = null;
    this.balanceRequest = null;
    this.lanes = null;
    this.utxos = [];
    this.balance = 0n;
  }

  /**
   * Pays out the entire balance of a stored session and marks it as finished
   * once the UTXO set is empty. Rejected attempts (e.g. pulls still in the mempool) are retried.
   */
  private async payoutStored(stored: StoredSession, auto: boolean): Promise<PayoutOutcome> {
    let wallet: SessionWallet;
    try {
      wallet = this.wallet?.address === stored.address ? this.wallet : new SessionWallet(await decryptPrivateKey(stored));
    } catch (err) {
      this.say('error', `Could not read the session key: ${errorText(err)}`);
      return { complete: false, record: null };
    }
    const previous = stored.status === 'payout' ? stored.payout : undefined;
    const txIds = [...(previous?.txIds ?? [])];
    let paid = BigInt(previous?.amount ?? '0');
    let lastError = '';
    let empty = false;
    for (let attempt = 0; attempt < 8; attempt++) {
      let utxos: Utxo[];
      try {
        utxos = await this.chain.getUtxos(stored.address);
      } catch (err) {
        lastError = errorText(err);
        await sleep(2500);
        continue;
      }
      if (!utxos.length) {
        empty = true;
        break;
      }
      const countBefore = txIds.length;
      try {
        const feeRate = await this.chain.feeRate();
        const batches = wallet.buildPayout(utxos, stored.returnAddress, feeRate);
        if (!batches.length) {
          lastError = `The remaining ${formatKas(sumAmounts(utxos), 8)} ${COIN} is too small for a payout.`;
          break;
        }
        for (const b of batches) {
          const id = await this.chain.submit(b.tx);
          if (!txIds.includes(id)) {
            txIds.push(id);
            paid += b.amount;
          }
        }
        lastError = '';
      } catch (err) {
        lastError = errorText(err);
      }
      if (txIds.length === countBefore) {
        await sleep(2500);
        continue;
      }
      if (stored.status === 'payout') {
        const payout = { txIds, amount: paid.toString(), to: stored.returnAddress, at: Date.now() };
        await updateStoredSession(stored.id, { payout }).catch(() => undefined);
      }
      // Wait for the UTXO set, even if a block notification arrived while the tab was suspended.
      for (let i = 0; i < 10 && !empty; i++) {
        await sleep(1000);
        const rest = await this.chain.getUtxos(stored.address).catch(() => null);
        empty = rest?.length === 0;
      }
      if (empty) break;
    }
    if (!empty) {
      this.say('error', lastError ? `Payout could not be completed: ${lastError}` : 'Waiting for Kaspa to confirm the payout.');
      return { complete: false, record: null };
    }
    const now = Date.now();
    const record = txIds.length ? { txIds, amount: paid.toString(), to: stored.returnAddress, at: now } : null;
    try {
      await updateStoredSession(stored.id, { status: 'closed', closedAt: now, ...(record ? { payout: record } : {}) });
    } catch {
      this.say('error', 'Could not save the payout status. Check it again.');
      return { complete: false, record: null };
    }
    if (auto && record) this.say('ok', `${formatKas(paid)} ${COIN} from your last session went to ${shortAddress(stored.returnAddress)}.`);
    return { complete: true, record };
  }
}
