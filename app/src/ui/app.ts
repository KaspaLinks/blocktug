// App frame: header with live network status, notices, view switching, events.
import { COIN, IS_MAINNET, NETWORK_LABEL, REPO_URL } from '../config';
import { escapeHtml as e, formatKas, formatNumber } from '../lib/format';
import type { Game } from '../game/game';
import { fetchCommunityStats, type CommunityStats, type RoundRankState } from '../game/communityStats';
import { buildPullLog, pullLogCsv, reflexLogCsv } from '../game/pullLog';
import { GalleryView, loadFullscreenPref, requestNativeFullscreen } from './galleryView';
import { renderPublicLeaderboards } from './leaderboards';
import { ReflexView } from './reflexView';
import { BlockHuntView } from './blockHuntView';
import { gameIntro, loadIntroSeen, saveIntroSeen, type IntroGame } from './gameIntro';
import { shareInputFor, shareResult } from './shareCard';
import { RoundView, preloadScene } from './roundView';
import { blockedView, boardsDialog, bootView, communityStatsView, depositView, doneView, giftCreatedView, giftView, homeView, readyView, recoveryPendingView, reflexResultView, resultView, returnAddressView, roundRankText } from './views';

const VERSION = '0.1.0';
/** Same breakpoint as the two-column result in styles.css. */
const WIDE_LAYOUT = window.matchMedia('(min-width: 1000px)');

function netbar(game: Game): string {
  if (game.demo) return `<div class="netbar demo">Demo · simulated chain, no network, play money only · <a href="./">Leave demo</a></div>`;
  if (IS_MAINNET) return `<div class="netbar main">${e(NETWORK_LABEL)} · real ${e(COIN)} · every pull and shot costs a small fee</div>`;
  return `<div class="netbar">${e(NETWORK_LABEL)} · test coins (${e(COIN)}), not real money</div>`;
}

function shell(game: Game): string {
  return `
    <header class="top">
      <button class="brand" type="button" data-action="overview" aria-label="KasGames overview">Kas<span>Games</span></button>
      <div class="live" aria-live="off">
        <span class="conn"><i class="dot" data-h="dot"></i><span data-h="conn">connecting …</span></span>
        <span class="daa" title="DAA score: the running counter of Kaspa blocks">DAA <b data-h="daa">–</b></span>
        <span class="bal" data-h="bal" hidden></span>
      </div>
    </header>
    ${netbar(game)}
    <div class="sessionbar" data-h="sessionbar" hidden>Session running. Your balance is stored encrypted in this browser. Do not clear your browser data now.</div>
    <div class="notice" data-h="notice" role="status" hidden><span data-h="noticeText"></span><button type="button" class="x" data-action="dismiss" aria-label="Close notice">×</button></div>
    <main id="view"></main>
    <dialog class="round-guide" aria-labelledby="round-guide-title" data-h="roundGuide"></dialog>
    <dialog class="board-dialog" aria-labelledby="board-dialog-title" data-h="boards"></dialog>
    <footer class="foot">
      <span>KasGames v${VERSION} · commit <span class="mono">${e(__COMMIT__)}</span></span>
      <span><a href="${e(REPO_URL)}" target="_blank" rel="noopener">Open source (MIT)</a> · from the <a href="https://kaspalinks.com" target="_blank" rel="noopener">Kaspa Links</a> family · <a href="./impressum/">Legal Notice</a></span>
    </footer>`;
}

function renderKey(game: Game): string {
  const v = game.view;
  const player = `${game.playerName}|${game.nameError}`;
  const gifts = game.openGifts.map((g) => `${g.session.id}:${g.balance}:${g.expired}:${!!g.link}`).join(',');
  switch (v.kind) {
    case 'boot':
    case 'recovering':
    case 'preparing':
    case 'payout':
      return `${v.kind}|${v.text}`;
    case 'blocked':
      return `${v.kind}|${v.title}`;
    case 'recoveryPending':
      return `${v.kind}|${game.chain.state}`;
    case 'returnAddress':
      return `${v.kind}|${player}|${game.nameDraft}|${game.addressError}|${game.returnAddressDraft}|${game.busy}`;
    case 'deposit':
      return `${v.kind}|${v.preparationFailed ?? ''}|${game.depositCheck}|${game.chain.state}|${game.busy}|${game.balance}|${game.wallet?.address ?? ''}`;
    case 'ready':
      return `${v.kind}|${player}|${game.balance}|${game.lanes?.size ?? 0}|${game.settling}|${game.busy}|${gifts}`;
    case 'result':
      return `${v.kind}|${player}|${game.balance}|${game.settling}|${game.lastResult?.window.start ?? ''}|${game.giftPlay?.state ?? ''}|${game.giftPlay?.returned ?? ''}`;
    case 'gift':
      return `${v.kind}|${player}|${game.giftPlay?.state ?? ''}|${game.giftPlay?.balance ?? ''}|${game.busy}`;
    case 'giftCreated':
      return `${v.kind}|${game.giftLink ?? ''}`;
    case 'round':
    case 'reflex':
      return v.kind;
    case 'reflexResult':
      return `${v.kind}|${player}|${game.balance}|${game.settling}|${game.lastReflex?.tries.length ?? ''}|${game.lastReflex?.inBlock ?? ''}`;
    default:
      return `${v.kind}|${player}|${game.lastPayout?.at ?? ''}|${game.best.pulls}|${game.busy}|${gifts}`;
  }
}

export function mountApp(root: HTMLElement, game: Game): void {
  root.innerHTML = shell(game);
  const view = root.querySelector('#view') as HTMLElement;
  const h = (name: string) => root.querySelector(`[data-h="${name}"]`) as HTMLElement;
  const guide = h('roundGuide') as HTMLDialogElement;
  let lastKey = '';
  let lastKind = '';
  /** Name at the last render: if it has changed, the rename succeeded and the form stays closed. */
  let renderedPlayer = game.playerName;
  let roundView: RoundView | GalleryView | BlockHuntView | ReflexView | null = null;
  let communityStats: CommunityStats | null = null;
  let sharingResult = false;
  let finale: Promise<void> | null = null;
  let renderedRank: RoundRankState | undefined;

  function renderMain(): void {
    const key = renderKey(game);
    if (key === lastKey) {
      const isReflex = game.view.kind === 'reflexResult';
      const result = isReflex ? game.lastReflex : game.view.kind === 'result' ? game.lastResult : null;
      if (result && result.leaderboardRank !== renderedRank) {
        const status = view.querySelector<HTMLElement>('[data-round-rank]');
        const last = game.lastResult?.mode;
        const mode = isReflex ? 'reflex' : last === 'gallery' || last === 'blockhunt' ? last : 'tug';
        if (status) status.innerHTML = roundRankText(result.leaderboardRank, mode);
        renderedRank = result.leaderboardRank;
      }
      return;
    }
    // After the round, first show the finale in the round view, then the result
    if (roundView && !(roundView instanceof ReflexView) && game.view.kind === 'result' && game.lastResult) {
      finale ??= roundView.finale(game.lastResult).then(() => {
        finale = null;
        roundView?.destroy();
        roundView = null;
        renderMain();
      });
      return;
    }
    lastKey = key;
    roundView?.destroy();
    roundView = null;
    const v = game.view;
    const sameKind = v.kind === lastKind;
    // For landscape on phones (styles.css): header and footer go away while the Shooting Gallery runs
    if (v.kind === 'round') document.body.dataset.round = game.roundMode;
    else delete document.body.dataset.round;
    // The same result redrawn (e.g. lanes ready): keep the expanded list open
    const keepList = sameKind && view.querySelector<HTMLDetailsElement>('details.txlist')?.open === true;
    const tableScroll = view.querySelector('.tx-table-wrap');
    const listScroll = { top: tableScroll?.scrollTop ?? 0, left: tableScroll?.scrollLeft ?? 0 };
    // A rename in progress survives the redraw (e.g. when the lanes become ready)
    const rename = sameKind ? view.querySelector<HTMLInputElement>('#rename') : null;
    const renameState =
      rename && rename.closest('details')?.open && game.playerName === renderedPlayer ? { value: rename.value, focused: document.activeElement === rename } : null;
    switch (v.kind) {
      case 'boot':
      case 'recovering':
      case 'preparing':
      case 'payout':
        view.innerHTML = bootView(v.text);
        break;
      case 'blocked':
        view.innerHTML = blockedView(v.title, v.text);
        break;
      case 'recoveryPending':
        view.innerHTML = recoveryPendingView(game);
        break;
      case 'home':
        view.innerHTML = homeView(game, communityStats);
        break;
      case 'returnAddress': {
        view.innerHTML = returnAddressView(game);
        const field = game.nameError || !game.nameDraft ? '#name' : game.addressError || !game.returnAddressDraft ? '#ret' : null;
        if (field) view.querySelector<HTMLInputElement>(field)?.focus();
        break;
      }
      case 'deposit':
        view.innerHTML = depositView(game);
        break;
      case 'ready':
        view.innerHTML = readyView(game, communityStats);
        void preloadScene(); // load the 3D scene while the player is still reading
        break;
      case 'reflex':
        if (game.reflex) roundView = new ReflexView(view, game.reflex, game.chain);
        break;
      case 'reflexResult':
        view.innerHTML = reflexResultView(game);
        renderedRank = game.lastReflex?.leaderboardRank;
        break;
      case 'round':
        // A gift round (ADR 0040) has no session wallet; the round and its lanes are enough
        if (game.round && game.lanes) {
          roundView =
            game.roundMode === 'blockhunt'
              ? new BlockHuntView(view, game.round, game.chain, game.blockHuntBest())
              : game.roundMode === 'gallery'
              ? new GalleryView(view, game.round, game.chain, game.galleryBest(), game.lanes.usable(game.pullFee), Number(game.round.window.start % 2_147_483_647n))
              : new RoundView(view, game.round, game.chain, game.best.pulls, game.lanes.usable(game.pullFee), !game.best.own);
        }
        break;
      case 'result':
        view.innerHTML = resultView(game);
        renderedRank = game.lastResult?.leaderboardRank;
        break;
      case 'giftCreated':
        view.innerHTML = giftCreatedView(game);
        break;
      case 'gift':
        view.innerHTML = giftView(game);
        break;
      case 'done':
        view.innerHTML = doneView(game);
        break;
    }
    for (const bar of view.querySelectorAll<HTMLElement>('[data-meter]')) bar.style.width = `${bar.dataset.meter}%`;
    if (renameState && !game.nameError) {
      const details = view.querySelector<HTMLDetailsElement>('details.rename');
      const input = view.querySelector<HTMLInputElement>('#rename');
      if (details && input) {
        details.open = true;
        input.value = renameState.value;
        if (renameState.focused) input.focus();
      }
    }
    if (v.kind === 'result') {
      const list = view.querySelector<HTMLDetailsElement>('details.txlist');
      // Wide screens show the pull log in its own column, so it starts open there.
      // A redraw of the same result keeps whatever the player chose.
      if (list && (sameKind ? keepList : WIDE_LAYOUT.matches)) {
        list.open = true;
        const wrap = list.querySelector('.tx-table-wrap');
        if (sameKind) wrap?.scrollTo(listScroll);
      }
      if (!sameKind) replayPullLog(view);
    }
    if (!sameKind) window.scrollTo({ top: 0 });
    lastKind = v.kind;
    renderedPlayer = game.playerName;
  }

  function renderHeader(): void {
    const c = game.chain;
    const dot = h('dot');
    dot.dataset.state = c.state === 'connected' ? (c.synced ? 'ok' : 'warn') : c.state === 'connecting' ? 'warn' : 'bad';
    const label = game.demo ? 'Demo chain' : NETWORK_LABEL;
    // ADR 0026: how many nodes receive every transaction (the demo chain has only one)
    const nodes = 'submitNodes' in c ? (c as { submitNodes: string[] }).submitNodes : [];
    const conn = nodes.length > 1 ? `${label} · ${nodes.length} nodes` : label;
    const connText = c.state === 'connected' ? (c.synced ? conn : 'Node not synced') : c.state === 'connecting' ? 'connecting …' : 'disconnected';
    const connTitle = nodes.length ? `Every transaction goes to: ${nodes.join(', ')}` : '';
    if (h('conn').title !== connTitle) h('conn').title = connTitle;
    if (h('conn').textContent !== connText) h('conn').textContent = connText;
    const daa = c.daa ? formatNumber(Number(c.daa)) : '–';
    if (h('daa').textContent !== daa) h('daa').textContent = daa;
    const bal = h('bal');
    const showBal = game.sessionOpen && game.view.kind !== 'deposit';
    bal.hidden = !showBal;
    if (showBal) bal.textContent = `${formatKas(game.balance, 2)} ${COIN}`;
    h('sessionbar').hidden = game.demo || !(game.sessionOpen && game.balance > 0n);
    const notice = h('notice');
    if (game.notice) {
      notice.hidden = false;
      notice.dataset.tone = game.notice.tone;
      h('noticeText').textContent = game.notice.text;
    } else {
      notice.hidden = true;
    }
  }

  let scheduled = false;
  function schedule(): void {
    if (scheduled) return;
    scheduled = true;
    // setTimeout instead of requestAnimationFrame: rAF pauses in background tabs, but the state should still be right.
    setTimeout(() => {
      scheduled = false;
      renderHeader();
      renderMain();
    }, 0);
  }

  game.subscribe(schedule);
  if (IS_MAINNET && !game.demo) {
    const refreshCommunityStats = async () => {
      const stats = await fetchCommunityStats();
      if (!stats || JSON.stringify(stats) === JSON.stringify(communityStats)) return;
      communityStats = stats;
      const section = view.querySelector('[data-community-stats]');
      if (section) section.innerHTML = communityStatsView(stats);
    };
    void refreshCommunityStats();
    setInterval(() => {
      if (document.visibilityState === 'visible' && view.querySelector('[data-community-stats]')) void refreshCommunityStats();
    }, 60_000);
  }
  game.chain.on('daa', () => {
    // Update the DAA ticker in the header at most four times per second
    if (!throttle) throttle = setTimeout(() => ((throttle = null), renderHeader()), 250);
  });
  let throttle: ReturnType<typeof setTimeout> | null = null;

  root.addEventListener('click', (ev) => {
    const target = (ev.target as Element).closest<HTMLElement>('[data-action]');
    if (!target || (target as HTMLButtonElement).disabled) return;
    switch (target.dataset.action) {
      case 'start':
        game.goToReturnAddress();
        break;
      case 'gift-start':
        game.goToReturnAddress(true);
        break;
      case 'copy-gift-link':
        void copyText(target.dataset.link ?? '', target, 'Link copied');
        break;
      case 'share-gift-link':
        void navigator.share?.({ title: 'A round of KasGames for you', text: 'I gifted you a round of KasGames: every click is a real Kaspa transaction.', url: target.dataset.link ?? '' }).catch(() => undefined);
        break;
      case 'take-back-gift':
        if (target.dataset.id) void game.takeBackGift(target.dataset.id);
        break;
      case 'overview':
        game.goToOverview();
        break;
      case 'home':
        void game.goHome();
        break;
      case 'kasware-address': {
        const input = view.querySelector<HTMLInputElement>('#ret');
        if (input) game.returnAddressDraft = input.value;
        const name = view.querySelector<HTMLInputElement>('#name');
        if (name) game.nameDraft = name.value;
        void game.fillFromKasWare();
        break;
      }
      case 'copy-address':
        void copyAddress(game, target);
        break;
      case 'kasware-deposit':
        void game.depositViaKasWare();
        break;
      case 'demo-deposit':
        game.demoDeposit();
        break;
      case 'retry-preparation':
        void game.retryPreparation();
        break;
      case 'retry-recovery':
        void game.retryRecovery();
        break;
      case 'check-deposit':
        void game.refreshBalance();
        break;
      case 'cancel-deposit':
        void game.cancelDeposit();
        break;
      case 'round-guide': {
        const mode = target.dataset.mode;
        // Gift round (ADR 0040): use the friend's nickname for the score.
        if (game.view.kind === 'gift' && !game.setGiftPlayerName(view.querySelector<HTMLInputElement>('#gift-name')?.value ?? '')) break;
        if (guide.open || !game.canPlayAnotherRound) break;
        if (mode !== 'gallery' && mode !== 'sprint' && mode !== 'reflex' && mode !== 'blockhunt') break;
        // ADR 0043: the intro in steps before the first round of a game, a short summary after that
        guide.innerHTML = gameIntro(mode, loadIntroSeen(mode) ? -1 : 0, IS_MAINNET && !game.demo);
        guide.showModal();
        break;
      }
      case 'intro': {
        const game_ = target.dataset.game as IntroGame | undefined;
        if (game_ !== 'gallery' && game_ !== 'sprint' && game_ !== 'reflex' && game_ !== 'blockhunt') break;
        guide.innerHTML = gameIntro(game_, Number(target.dataset.step ?? 0), IS_MAINNET && !game.demo);
        if (!guide.open) guide.showModal();
        break;
      }
      case 'round': {
        const mode = target.dataset.mode;
        if (mode === 'gallery' || mode === 'sprint' || mode === 'blockhunt') saveIntroSeen(mode);
        if (guide.open) guide.close();
        if (!game.canPlayAnotherRound) break;
        // The browser's full screen only works directly from the click (ADR 0028)
        if (mode === 'gallery' && loadFullscreenPref()) void requestNativeFullscreen();
        void game.startRound(mode === 'gallery' || mode === 'sprint' || mode === 'blockhunt' ? mode : undefined);
        break;
      }
      case 'end':
        void game.endSession();
        break;
      case 'dismiss':
        game.clearNotice();
        break;
      case 'reflex-start':
        saveIntroSeen('reflex');
        if (guide.open) guide.close();
        void game.startReflex();
        break;
      case 'show-leaderboards': {
        const boards = h('boards') as HTMLDialogElement;
        if (boards.open) break;
        boards.innerHTML = boardsDialog(game);
        boards.showModal();
        const grid = boards.querySelector<HTMLElement>('.board-grid');
        if (grid && IS_MAINNET && !game.demo) {
          const mode = game.view.kind === 'reflexResult' ? 'reflex' : game.view.kind === 'result' && game.lastResult?.mode === 'sprint' ? 'tug' : 'gallery';
          void renderPublicLeaderboards(grid, mode);
        }
        break;
      }
      case 'pull-log-csv':
        downloadPullLog(game);
        break;
      case 'reflex-csv':
        downloadReflexLog(game);
        break;
      case 'share-result': {
        const r = game.lastResult;
        if (r && !sharingResult && target instanceof HTMLButtonElement) {
          sharingResult = true;
          target.disabled = true;
          void shareResult(shareInputFor(game, r, buildPullLog(r))).catch(() => {
            game.notice = { tone: 'error', text: 'Could not create the result image. Try again or use Post on X.' };
            game.changed();
          }).finally(() => {
            sharingResult = false;
            target.disabled = false;
          });
        }
        break;
      }
    }
  });

  root.addEventListener('submit', (ev) => {
    const form = ev.target as HTMLFormElement;
    if (form.dataset.form === 'return') {
      ev.preventDefault();
      const address = form.querySelector<HTMLInputElement>('#ret');
      const name = form.querySelector<HTMLInputElement>('#name');
      void game.confirmReturnAddress(address?.value ?? '', name?.value ?? '');
    } else if (form.dataset.form === 'rename') {
      ev.preventDefault();
      const input = form.querySelector<HTMLInputElement>('#rename');
      void game.renamePlayer(input?.value ?? '');
    }
  });

  // While money is on its way, do not navigate away by accident.
  window.addEventListener('beforeunload', (ev) => {
    if (['preparing', 'round', 'payout'].includes(game.view.kind)) ev.preventDefault();
  });

  schedule();
}

/** Makes the pull log's boxes appear at the round's pace, 20 times as fast. Via CSSOM, because the CSP forbids inline styles. */
function replayPullLog(view: HTMLElement): void {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const grid = view.querySelector<HTMLElement>('.tx-grid');
  if (!grid) return;
  for (const dot of grid.querySelectorAll<HTMLElement>('.tx')) dot.style.animationDelay = `${Math.round(Number(dot.dataset.t ?? 0) / 20)}ms`;
  grid.classList.add('replay');
}

function downloadPullLog(game: Game): void {
  const r = game.lastResult;
  if (!r) return;
  downloadCsv(pullLogCsv(buildPullLog(r)), `kasgames-${r.mode === 'gallery' ? 'shooting-gallery' : r.mode === 'blockhunt' ? 'block-hunt' : 'tug-of-war'}-${game.demo ? 'demo-' : ''}${r.window.start}.csv`);
}

function downloadReflexLog(game: Game): void {
  const r = game.lastReflex;
  if (!r) return;
  downloadCsv(reflexLogCsv(r.tries), `kasgames-reflex-${game.demo ? 'demo-' : ''}${r.startDaa}.csv`);
}

function downloadCsv(csv: string, fileName: string): void {
  // BOM, so spreadsheets read special characters correctly
  const blob = new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

async function copyAddress(game: Game, button: HTMLElement): Promise<void> {
  const address = game.wallet?.address;
  if (!address) return;
  try {
    await navigator.clipboard.writeText(address);
    button.textContent = 'Copied';
  } catch {
    const source = document.querySelector('[data-copy-source]');
    if (source) window.getSelection()?.selectAllChildren(source);
    button.textContent = 'Address selected';
  }
  setTimeout(() => (button.textContent = 'Copy address'), 2000);
}

async function copyText(text: string, button: HTMLElement, done: string): Promise<void> {
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    const before = button.textContent;
    button.textContent = done;
    setTimeout(() => (button.textContent = before), 1600);
  } catch {
    // Clipboard blocked: the link is in the text field to copy by hand
  }
}
