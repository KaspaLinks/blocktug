// Static views as HTML templates. All values go through escapeHtml.
// UI texts in English (ADR 0022), terms per the column "UI label" in the glossary (CONTEXT.md).
import {
  CHAIN_DEPTH,
  COIN,
  DEPOSIT_SOMPI,
  EXPLORER,
  FAUCET_URL,
  IS_MAINNET,
  LANE_COUNT,
  MAX_PULLS_PER_ROUND,
  MIN_PULL_INTERVAL_MS,
  NETWORK_LABEL,
  REFUND_MIN_SOMPI,
  REPO_URL,
  SPRINT_PULL_PAYLOAD,
  blockHuntPayload,
  reflexPayload,
  shotPayload,
} from '../config';
import {
  count,
  escapeHtml as e,
  formatDateTime,
  formatKas,
  formatMs,
  formatNumber,
  formatShortDate,
  plural,
  shortAddress,
  shortTxId,
  toHex,
} from '../lib/format';
import { paymentUri } from '../lib/kaspaUri';
import type { CommunityStats, RoundRankState } from '../game/communityStats';
import type { BlockHuntOutcome, Game, GalleryOutcome, LastResult, RoundMode } from '../game/game';
import type { BlockHuntEntry, ReflexEntry } from '../game/localBoard';
import { NAME_MAX } from '../game/playerName';
import { PULL_STATUS_LABEL, buildPullLog, type PullLog, type PullLogEntry } from '../game/pullLog';
import type { PullStatus } from '../game/scoring';
import { hasKasWare } from '../wallet/kasware';
import { galleryAccuracy, galleryScore, leaderboardsView, resultLeaderboard, tugScore, type BoardGame } from './leaderboards';
import { qrSvg } from './qr';
import { GIFT_DAYS, GIFT_PULLS_PER_LANE } from '../gift/gift';
import { canShareImage, shareInputFor, xPostUrl } from './shareCard';
import { REFLEX_IMAGE, gameGuides, reflexGuideText } from './roundIntro';
import { REFLEX_PENALTY_MS } from '../game/reflexRound';

const kas = (sompi: bigint, digits = 4) => `${formatKas(sompi, digits)} ${COIN}`;

function spinner(text: string): string {
  return `<section class="card wait" aria-busy="true"><div class="spin" aria-hidden="true"></div><p>${e(text)}</p></section>`;
}

export function bootView(text: string): string {
  return spinner(text);
}

export function blockedView(title: string, text: string): string {
  return `<section class="card blocked"><h2>${e(title)}</h2><p>${e(text)}</p></section>`;
}

export function recoveryPendingView(game: Game): string {
  const connected = game.chain.state === 'connected';
  return `<section class="card">
    <h2>Check your saved session</h2>
    <p>KasGames couldn't verify a saved session. Your session is still saved in this browser.</p>
    <p class="note">${connected ? 'Check it again before starting a new session.' : 'Waiting to reconnect to Kaspa.'}</p>
    <button class="btn primary" type="button" data-action="retry-recovery" ${connected ? '' : 'disabled'}>Check again</button>
  </section>`;
}

/** Personal bests of the current name for the start page and the game choice */
function bestLine(game: Game): string {
  const gallery = game.galleryBest();
  const parts = [
    gallery !== null ? `Shooting Gallery: <b>${e(count(gallery, 'point', 'points'))}</b>` : '',
    game.best.own ? `Tug of War: <b>${e(count(game.best.pulls, 'pull', 'pulls'))}</b>` : `Tug of War to beat: <b>${e(count(game.best.pulls, 'pull', 'pulls'))}</b> (starting value)`,
  ].filter(Boolean);
  return parts.join(' · ');
}

export function homeView(game: Game, stats: CommunityStats | null = null): string {
  const last = game.lastPayout;
  const previews = [
    gameGuides.gallery,
    gameGuides.sprint,
    { image: REFLEX_IMAGE, title: reflexGuideText.title },
    gameGuides.blockhunt,
  ];
  return `
    <div class="home">
    <section class="hero home-hero">
      <div class="home-intro">
      <h1 class="title">Kas<span>Games</span></h1>
      <p class="lead">Play Tug of War, Shooting Gallery, Reflex or Block Hunt. See your moves become Kaspa transactions and watch them land in blocks.</p>
      <div class="cta home-actions">
        <button class="btn primary big" type="button" data-action="start">Play</button>
        ${game.giftsEnabled ? '<button class="btn big" type="button" data-action="gift-start">Gift a round</button>' : ''}
        <a class="btn ghost big" href="./leaderboards/${import.meta.env.DEV && game.demo ? e(location.search) : ''}">Leaderboards</a>
      </div>
      <p class="note home-risk">An experimental, open-source game. Deposit exactly ${e(kas(DEPOSIT_SOMPI, 0))} from your own wallet. Network fees go to miners, and the rest comes back when you end your session.</p>
      <p class="best">${game.playerName ? `Welcome back, <b>${e(game.playerName)}</b><br>` : ''}${bestLine(game)}</p>
      ${import.meta.env.DEV && !game.demo ? '<p class="note"><a href="?demo">Demo session without network</a> (dev server only)</p>' : ''}
      </div>
      <div class="home-games">
        ${previews.map(({ image, title }) => `<figure><img src="${image}" alt=""><figcaption>${e(title)}</figcaption></figure>`).join('')}
      </div>
    </section>
    ${last ? `<section class="card slim home-payout"><p>Last payout <b>${e(kas(BigInt(last.amount)))}</b> · ${e(formatDateTime(last.at))} · <span class="mono">${e(shortAddress(last.to))}</span>${last.txIds[0] && !game.demo ? ` · <a href="${e(EXPLORER.tx(last.txIds[0]))}" target="_blank" rel="noopener">View in explorer</a>` : ''}</p></section>` : ''}
    ${communityStatsSlot(stats)}
    <div class="home-details">
    <section class="card">
      <h2>How a session works</h2>
      <ol class="steps">
        <li>Enter your name and a return address you control.</li>
        <li>Send ${e(kas(DEPOSIT_SOMPI, 0))} from your wallet. KasGames detects it automatically.</li>
        <li>Play a round and see your transactions in the round report.</li>
        <li>End your session to send the remaining balance back.</li>
      </ol>
    </section>
    <section class="card">
      <h2>What it costs</h2>
      <table class="facts">
        <tr><td>Splitting the deposit into 9 lanes</td><td>≈ 0.08 ${COIN}</td></tr>
        <tr><td>Full round with ${MAX_PULLS_PER_ROUND} transactions</td><td>≈ 0.5 ${COIN}</td></tr>
        <tr><td>Payout at the end</td><td>≈ 0.01 ${COIN}</td></tr>
        <tr><td>The rest of the ${e(formatKas(DEPOSIT_SOMPI, 0))} ${COIN}</td><td>comes back</td></tr>
      </table>
      <p class="note">The fees go to the miners, not to KasGames. Values at the minimum feerate of 100 sompi per gram.</p>
    </section>
    </div>
    ${openGiftsCard(game)}
    ${lanesExplainer()}
    <details class="card home-safety">
      <summary>Session and browser storage</summary>
      <ul>
        <li>During a session the key of the session wallet is stored encrypted in this browser. If you clear your browser data, you lose the balance in it. That is why the deposit is fixed at ${e(kas(DEPOSIT_SOMPI, 0))}.</li>
        <li>You can resume an open session in this browser. Select <b>End and pay out</b> to send the remaining balance to your return address.</li>
        <li>${IS_MAINNET && !game.demo ? 'Your nickname appears on the public leaderboard and stays off-chain.' : 'Your name stays in this browser.'}</li>
        <li>KasGames is an independent open-source project from the Kaspa Links family. The code is on <a href="${e(REPO_URL)}" target="_blank" rel="noopener">GitHub</a>.</li>
      </ul>
    </details>
    </div>`;
}

function communityStatsSlot(stats: CommunityStats | null): string {
  return `<div data-community-stats>${stats ? communityStatsView(stats) : ''}</div>`;
}

export function communityStatsView(stats: CommunityStats): string {
  const metrics = [
    { label: 'Reported rounds', value: formatNumber(stats.rounds) },
    { label: 'Verified transactions', value: formatNumber(stats.transactions) },
    { label: 'Miner fees from game moves', value: kas(BigInt(stats.minerFeesSompi), 8) },
    { label: 'Average time to a block', value: stats.averageBlockMs === null ? '—' : formatMs(stats.averageBlockMs) },
  ];
  return `
    <section class="card community-stats" aria-labelledby="community-stats-title">
      <h2 id="community-stats-title">KasGames Mainnet activity</h2>
      <dl class="community-metrics">
        ${metrics.map(({ label, value }) => `<div><dt>${label}</dt><dd>${e(value)}</dd></div>`).join('')}
      </dl>
      <p class="note">${stats.since ? `Since ${e(formatShortDate(Date.parse(stats.since)))}.` : 'Waiting for the first verified round.'}${stats.blockSamples ? ` Timing from ${e(count(stats.blockSamples, 'browser observation', 'browser observations'))}.` : ''}</p>
    </section>`;
}

/**
 * Home page: why the deposit becomes lanes (glossary: lane, chain depth; ADR 0013).
 * The picture is an SVG with SMIL animation, because the CSP forbids inline styles
 * and so per-element animation delays in CSS. Reduced motion gets a still picture.
 */
function lanesExplainer(): string {
  const inFlight = LANE_COUNT * CHAIN_DEPTH;
  const still = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
  const top = 34;
  const gap = 24;
  const start = 118;
  const travel = 368;
  const duration = 1.8;
  let lanes = '';
  for (let i = 0; i < LANE_COUNT; i++) {
    const y = top + i * gap;
    lanes += `<path class="lanes-fan" d="M76 130 C 98 130, 96 ${y}, ${start} ${y}"/><line class="lanes-track" x1="${start}" y1="${y}" x2="${start + travel}" y2="${y}"/><rect class="lanes-block" x="500" y="${y - 9}" width="64" height="18" rx="4"/>`;
    // The lane's block tile lights up whenever one of its pulls arrives (every duration / CHAIN_DEPTH)
    const period = duration / CHAIN_DEPTH;
    const arrival = (duration - ((i * 0.13) % duration)) % period;
    if (!still) lanes += `<rect class="lanes-hit" x="500" y="${y - 9}" width="64" height="18" rx="4" opacity="0"><animate attributeName="opacity" values="0.85;0;0" keyTimes="0;0.7;1" dur="${period.toFixed(2)}s" begin="${(arrival - period).toFixed(2)}s" repeatCount="indefinite"/></rect>`;
    for (let k = 0; k < CHAIN_DEPTH; k++) {
      const phase = ((k / CHAIN_DEPTH) * duration + i * 0.13) % duration;
      const square = `<rect class="lanes-tx" x="${start - 5}" y="${y - 5}" width="10" height="10" rx="2"`;
      lanes += still
        ? `${square} transform="translate(${Math.round((phase / duration) * travel)} 0)"/>`
        : `${square}><animateTransform attributeName="transform" type="translate" from="0 0" to="${travel} 0" dur="${duration}s" begin="-${phase.toFixed(2)}s" repeatCount="indefinite"/><animate attributeName="opacity" values="0;1;1;0" keyTimes="0;0.08;0.9;1" dur="${duration}s" begin="-${phase.toFixed(2)}s" repeatCount="indefinite"/></rect>`;
    }
  }
  return `
    <section class="card home-lanes" aria-labelledby="lanes-title">
      <div>
        <h2 id="lanes-title">Why your deposit becomes ${LANE_COUNT} lanes</h2>
        <p class="note">Kaspa makes about 10 blocks per second. To keep up, KasGames has to send up to 10 transactions per second from one session wallet.</p>
        <dl class="lane-facts">
          <div><dt>One chain is too slow</dt><dd>Every pull spends the coin that the previous pull created, and a pull can only go into a block once its parent is already in one. A single chain managed about 3 to 4 per second in our tests.</dd></div>
          <div><dt>So your deposit becomes ${LANE_COUNT} lanes</dt><dd>Setup splits it into ${LANE_COUNT} coins. Each lane is its own chain with up to ${CHAIN_DEPTH} pulls on their way at once: ${inFlight} in flight, enough for 10 per second.</dd></div>
          <div><dt>Why exactly ${e(kas(DEPOSIT_SOMPI, 0))}</dt><dd>Kaspa makes very small coins expensive (KIP-9), so each lane needs about 1 ${COIN}. Everyone gets the same ${LANE_COUNT} lanes and the same top speed.</dd></div>
        </dl>
        <p class="note">In the Shooting Gallery, “Shots ready” shows how many of the ${inFlight} places are free right now.</p>
      </div>
      <figure class="lanes-figure">
        <svg class="lanes-svg" viewBox="0 0 580 246" role="img" aria-labelledby="lanes-svg-title">
          <title id="lanes-svg-title">The deposit is split into ${LANE_COUNT} lanes. On each lane up to ${CHAIN_DEPTH} transactions travel to the blocks at the same time.</title>
          <text class="lanes-label" x="46" y="14" text-anchor="middle">deposit</text>
          <text class="lanes-label" x="${start + travel / 2}" y="14" text-anchor="middle">${LANE_COUNT} lanes · up to ${CHAIN_DEPTH} on the way each</text>
          <text class="lanes-label" x="532" y="14" text-anchor="middle">blocks</text>
          ${lanes}
          <circle class="lanes-coin" cx="46" cy="130" r="30"/>
          <text class="lanes-coin-label" x="46" y="135">${e(kas(DEPOSIT_SOMPI, 0))}</text>
        </svg>
      </figure>
    </section>`;
}

export function returnAddressView(game: Game): string {
  const placeholder = IS_MAINNET ? 'kaspa:q…' : 'kaspatest:q…';
  return `
    <section class="card step name-step">
      <p class="eyebrow">${game.giftDraft ? 'Gift a round · step 1 of 3' : 'Step 1 of 3'}</p>
      <h2>${game.giftDraft ? 'Who is giving, and where does the rest go back?' : 'Who is playing, and where does the rest go?'}</h2>
      ${game.returnsToPlay ? `<p class="note">Fund the gift with a separate ${e(kas(DEPOSIT_SOMPI, 0))} deposit, then return to your game.</p>` : ''}
      <div class="name-step-body">
      <form data-form="return" novalidate>
        <label for="name">Your name</label>
        <input id="name" name="name" autocomplete="nickname" maxlength="${NAME_MAX}" spellcheck="false" placeholder="e.g. Satoshi" value="${e(game.nameDraft)}" ${game.nameError ? 'aria-invalid="true" aria-describedby="name-err"' : 'aria-describedby="name-hint"'}>
        ${game.nameError ? `<p class="field-error" id="name-err" role="alert">${e(game.nameError)}</p>` : `<p class="hint" id="name-hint">${game.giftDraft ? 'Shown to the friend who opens your gift.' : IS_MAINNET && !game.demo ? 'Choose a nickname for the public leaderboard.' : 'Shown in this browser.'} 3 to ${NAME_MAX} characters.</p>`}
        <label for="ret">Return address (${e(NETWORK_LABEL)})</label>
        <input id="ret" name="ret" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" inputmode="text" placeholder="${e(placeholder)}" value="${e(game.returnAddressDraft)}" ${game.addressError ? 'aria-invalid="true" aria-describedby="ret-err"' : 'aria-describedby="ret-hint"'}>
        ${game.addressError ? `<p class="field-error" id="ret-err" role="alert">${e(game.addressError)}</p>` : '<p class="hint" id="ret-hint">At the end of the session KasGames sends everything that is left to this address. Use your own wallet address, not an exchange address.</p>'}
        <div class="row">
          <button class="btn primary" type="submit" ${game.busy ? 'disabled' : ''}>Continue to deposit</button>
          ${hasKasWare() ? '<button class="btn" type="button" data-action="kasware-address">Use KasWare address</button>' : ''}
          <button class="btn ghost" type="button" data-action="home" ${game.busy ? 'disabled' : ''}>${game.returnsToPlay ? 'Back to game' : 'Back'}</button>
        </div>
      </form>
      <aside class="next-steps" aria-labelledby="next-steps-title">
        <h3 id="next-steps-title">What happens next</h3>
        ${game.giftDraft ? giftSteps() : `<ol class="steps">
          <li><b>Deposit exactly ${e(kas(DEPOSIT_SOMPI, 0))}</b> to a session wallet that lives only in this browser.</li>
          <li><b>Choose a game</b> and play as many rounds as you like. Every pull, shot and tap is a real transaction.</li>
          <li><b>End the session</b> whenever you want. Everything that is left goes back to your return address.</li>
        </ol>`}
      </aside>
      </div>
    </section>`;
}

export function depositView(game: Game): string {
  const address = game.wallet?.address ?? '';
  const received = game.balance;
  const missing = DEPOSIT_SOMPI - received;
  const failure = game.view.kind === 'deposit' ? game.view.preparationFailed : undefined;
  const giftSplitPending = Boolean(game.session?.gift && game.session.pendingSplit);
  const funded = missing <= 0n || Boolean(failure || game.session?.pendingSplit);
  const connected = game.chain.state === 'connected';
  const verified = connected && game.depositCheck === 'verified';
  const percent = Math.min(100, Number((received * 100n) / DEPOSIT_SOMPI));
  const waitingText = received > 0n ? `Still waiting for ${kas(missing)}. We'll detect it automatically.` : "Waiting for your deposit. We'll detect it automatically.";
  const checkingText = !connected
    ? 'Reconnecting to Kaspa. Checking will resume automatically.'
    : game.depositCheck === 'retrying' ? 'The balance check was interrupted. KasGames is trying again.' : 'Checking the session balance on Kaspa …';
  const fundedText = failure === 'before-submit'
    ? 'Game setup failed. You can try again with this deposit.'
    : failure === 'after-submit'
      ? giftSplitPending ? 'The gift setup is still unconfirmed. Check again to finish your gift.' : 'Game setup is still unconfirmed. Check it again or return your balance.'
      : 'Preparing your game …';
  return `
    <section class="card step deposit-step">
      <p class="eyebrow">Step 2 of 3</p>
      <h2>${funded ? 'Deposit received' : verified ? `Deposit exactly ${e(kas(DEPOSIT_SOMPI, 0))}${game.session?.gift ? ' for the gift' : ''}` : 'Checking your deposit'}</h2>
      ${game.session?.gift && !funded ? `<p class="note">Your friend can play one round with it, about ${e(kas(BigInt(LANE_COUNT) * GIFT_PULLS_PER_LANE * 230_000n, 1))} in network fees at most. The rest comes back to <span class="mono">${e(shortAddress(game.session.returnAddress))}</span>.</p>` : ''}
      ${funded ? `
      <p class="note deposit-status" role="status">
        ${failure ? '' : '<span class="spin" aria-hidden="true"></span>'}${e(fundedText)}
      </p>` : !verified ? `
      <div class="deposit-check">
        <p class="deposit-status" role="status"><span class="spin" aria-hidden="true"></span>${e(checkingText)}</p>
        <p class="note">If you already sent the deposit, wait for the balance check before sending again.</p>
      </div>` : `
      <div class="deposit">
        <figure class="qr-box">
          ${qrSvg(paymentUri(address, missing), `QR code: ${address}`)}
          <figcaption>Scan with your Kaspa wallet</figcaption>
        </figure>
        <div class="deposit-info">
          <label>Your session wallet address</label>
          <div class="addr mono" data-copy-source>${e(address)}</div>
          <div class="row">
            <button class="btn" type="button" data-action="copy-address">Copy address</button>
            ${game.demo ? '<button class="btn primary" type="button" data-action="demo-deposit">Deposit play money (demo)</button>' : hasKasWare() ? '<button class="btn primary" type="button" data-action="kasware-deposit">Deposit with KasWare</button>' : ''}
          </div>
          <div class="meter" role="progressbar" aria-label="Deposit received" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}"><i data-meter="${percent}"></i></div>
          <p class="received">Received: <b>${e(formatKas(received))}</b> of ${e(kas(DEPOSIT_SOMPI, 0))}</p>
          <p class="note deposit-status" role="status"><span class="spin" aria-hidden="true"></span>${e(waitingText)}</p>
        </div>
      </div>`}
      <div class="deposit-footer">
        <p class="note">Playing as <b>${e(game.playerName)}</b> · return address <span class="mono">${e(shortAddress(game.session?.returnAddress ?? ''))}</span></p>
        <div class="row">
        ${!funded && !verified && connected ? '<button class="btn" type="button" data-action="check-deposit">Check balance now</button>' : ''}
        ${failure ? `<button class="btn primary" type="button" data-action="retry-preparation" ${connected && !game.busy ? '' : 'disabled'}>${failure === 'before-submit' ? 'Try again' : 'Check setup again'}</button>` : ''}
        ${giftSplitPending ? '' : `<button class="btn ghost" type="button" data-action="cancel-deposit" ${connected && !game.busy && (verified || funded) ? '' : 'disabled'}>${funded || received > 0n ? 'Return funds' : game.returnsToPlay ? 'Cancel and return to game' : 'Cancel'}</button>`}
        ${game.demo ? '' : `<a class="btn ghost" href="${e(EXPLORER.address(address))}" target="_blank" rel="noopener">View in explorer</a>`}
        </div>
      </div>
      ${!funded && verified ? `<p class="note deposit-why"><b>Why exactly ${e(kas(DEPOSIT_SOMPI, 0))}?</b> KasGames splits your deposit into ${LANE_COUNT} lanes, so up to ${1000 / MIN_PULL_INTERVAL_MS} of your transactions per second can be on the way at once. Kaspa makes very small coins expensive (KIP-9), so each lane needs about 1 ${e(COIN)}, and everyone plays with the same top speed. You only pay network fees, about 0.5 ${e(COIN)} for a full round; everything else comes back when you end the session.</p>` : ''}
      ${!funded && verified ? `<details class="deposit-more"><summary>What if I send more?</summary><p class="note">Extra amounts of ${e(kas(REFUND_MIN_SOMPI, 0))} or more go back to your return address during setup. Smaller extras come back with the payout.</p></details>` : ''}
      ${FAUCET_URL && !game.demo && !funded && verified ? `<p class="note">Get free ${e(COIN)} from the <a href="${e(FAUCET_URL)}" target="_blank" rel="noopener">faucet</a>.</p>` : ''}
    </section>`;
}

/** ADR 0023: change the name between rounds. On an error the form stays open. */
function playerBar(game: Game): string {
  const open = game.nameError ? ' open' : '';
  return `
      <details class="rename"${open}>
        <summary>Playing as <b>${e(game.playerName)}</b> · <span class="link">Change</span></summary>
        <form data-form="rename" novalidate>
          <label for="rename">New name</label>
          <div class="row">
            <input id="rename" name="rename" autocomplete="nickname" maxlength="${NAME_MAX}" spellcheck="false" value="${e(game.nameDraft || game.playerName)}" ${game.nameError ? 'aria-invalid="true" aria-describedby="rename-err"' : ''}>
            <button class="btn" type="submit">Save</button>
          </div>
          ${game.nameError ? `<p class="field-error" id="rename-err" role="alert">${e(game.nameError)}</p>` : '<p class="hint">New rounds count for the new name. Earlier entries keep their name.</p>'}
        </form>
      </details>`;
}

export function readyView(game: Game, stats: CommunityStats | null = null): string {
  const pulls = game.lanes ? game.lanes.remainingPulls(game.pullFee) : 0;
  const rounds = Math.floor(pulls / MAX_PULLS_PER_ROUND);
  return `
    <section class="ready" aria-labelledby="pick-game-title">
      <div class="ready-heading">
        <div>
          <h1 id="pick-game-title">Choose your game</h1>
          <p>Every shot or pull can become a Kaspa transaction. A round lasts about 30 seconds.</p>
        </div>
        ${playerBar(game)}
      </div>
      ${modePicker(game)}
      <div class="ready-session">
        <dl class="ready-facts">
          <div><dt>Session balance</dt><dd>${e(kas(game.balance))}</dd></div>
          <div><dt>Fee per transaction</dt><dd>${e(kas(game.pullFee, 6))}</dd></div>
          <div><dt>Full rounds left (est.)</dt><dd>${formatNumber(rounds)}</dd></div>
        </dl>
        <div class="row ready-actions">
          <button class="btn" type="button" data-action="show-leaderboards">Leaderboards</button>
          ${giftFromPlayButton(game)}
          <button class="btn ghost" type="button" data-action="end">End and pay out</button>
        </div>
      </div>
      ${openGiftsCard(game)}
      ${communityStatsSlot(stats)}
    </section>`;
}

function giftFromPlayButton(game: Game): string {
  if (!game.giftsEnabled) return '';
  return `<button class="btn" type="button" data-action="gift-start" ${game.canGiftFromPlay ? '' : 'disabled'}>Gift a round</button>`;
}

/** Keep the game session open while the player checks both leaderboards. */
export function boardsDialog(game: Game): string {
  const publicScores = IS_MAINNET && !game.demo;
  return `
    <h2 id="board-dialog-title">Leaderboards</h2>
    <p class="note">${publicScores ? 'Top scores across all Mainnet players.' : 'Top scores saved in this browser.'}</p>
    <div class="board-grid">${publicScores ? '' : leaderboardsView(game.demo ? 'demo' : undefined)}</div>
    <form method="dialog" class="row">
      <button class="btn primary" type="submit">Back to the game</button>
    </form>`;
}

/** Choice of the game for the next round. */
function modePicker(game: Game): string {
  const off = game.canPlayAnotherRound ? '' : 'disabled';
  const gallery = game.galleryBest();
  const modes = [
    { mode: 'gallery', text: 'Tap moving targets and aim for the center.', best: gallery !== null ? `Your best: ${count(gallery, 'point', 'points')}` : 'No personal best yet' },
    { mode: 'sprint', text: 'Pull as fast as you can to beat your best.', best: `${game.best.own ? 'Your best' : 'Starting value'}: ${count(game.best.pulls, 'pull', 'pulls')}` },
  ] as const;
  const huntBest = game.blockHuntBest();
  const huntCard = game.blockHuntEnabled
    ? `
    <button class="mode-card" type="button" data-action="round-guide" data-mode="blockhunt" ${off}>
      <img class="mode-image" src="${gameGuides.blockhunt.image}" alt="">
      <span class="mode-body">
        <span class="mode-name">${gameGuides.blockhunt.title} <small class="mode-new">new</small></span>
        <span class="mode-text">Kaspa's own blocks fly by as targets. Shoot them.</span>
        <span class="mode-meta"><span class="mode-best">${huntBest === null ? 'No personal best yet' : `Your best: ${e(count(huntBest, 'point', 'points'))}`}</span><span class="mode-arrow" aria-hidden="true">→</span></span>
      </span>
    </button>`
    : '';
  const reflexBest = game.reflexBest();
  const reflexCard = game.reflexEnabled
    ? `
    <button class="mode-card" type="button" data-action="round-guide" data-mode="reflex" ${off}>
      <img class="mode-image" src="${REFLEX_IMAGE}" alt="">
      <span class="mode-body">
        <span class="mode-name">${reflexGuideText.title} <small class="mode-new">new</small></span>
        <span class="mode-text">${e(reflexGuideText.text)}</span>
        <span class="mode-meta"><span class="mode-best">${reflexBest === null ? 'No personal best yet' : `Your best: ${formatNumber(reflexBest)} ms average`}</span><span class="mode-arrow" aria-hidden="true">→</span></span>
      </span>
    </button>`
    : '';
  const cards = 2 + (reflexCard ? 1 : 0) + (huntCard ? 1 : 0);
  return `<div class="modes${cards === 3 ? ' three' : cards === 4 ? ' four' : ''}">${modes.map(({ mode, text, best }) => `
    <button class="mode-card" type="button" data-action="round-guide" data-mode="${mode}" ${off}>
      <img class="mode-image" src="${gameGuides[mode].image}" alt="">
      <span class="mode-body">
        <span class="mode-name">${gameGuides[mode].title}</span>
        <span class="mode-text">${e(text)}</span>
        <span class="mode-meta"><span class="mode-best">${e(best)}</span><span class="mode-arrow" aria-hidden="true">→</span></span>
      </span>
    </button>`).join('')}${reflexCard}${huntCard}</div>`;
}

function roundButtons(game: Game, again: RoundMode): string {
  if (game.giftPlay) return giftAfterRound(game);
  const off = game.canPlayAnotherRound ? '' : 'disabled';
  const other = again === 'gallery' ? 'sprint' : 'gallery';
  return `
      <div class="row">
        <button class="btn primary big" type="button" data-action="round" data-mode="${again}" ${off}>Play again</button>
        <button class="btn" type="button" data-action="round-guide" data-mode="${other}" ${off}>${other === 'gallery' ? 'Shooting Gallery' : 'Tug of War'}</button>
        <button class="btn" type="button" data-action="overview">Choose game</button>
        ${giftFromPlayButton(game)}
        <button class="btn ghost" type="button" data-action="end" ${game.settling ? 'disabled' : ''}>End and pay out</button>
      </div>`;
}

export function resultView(game: Game): string {
  const r = game.lastResult;
  if (!r) return readyView(game);
  if (r.mode === 'gallery' && r.gallery) return galleryResultView(game, r, r.gallery);
  if (r.mode === 'blockhunt' && r.hunt) return blockHuntResultView(game, r, r.hunt);
  const s = r.score;
  const prev = r.previousBest;
  let verdict: string;
  if (r.interrupted) verdict = 'The connection dropped during the round. The result does not count as a personal best.';
  else if (r.isNewBest && prev.own) verdict = `New personal best! ${count(s.counted - prev.pulls, 'pull', 'pulls')} more than before.`;
  else if (r.isNewBest) verdict = s.counted > prev.pulls ? 'Starting value beaten. This is your first personal best.' : 'This is your first personal best.';
  else verdict = `Your best: ${count(prev.pulls, 'pull', 'pulls')}. You were ${formatNumber(prev.pulls - s.counted)} short.`;
  const pulls = game.lanes ? game.lanes.remainingPulls(game.pullFee) : 0;
  const log = buildPullLog(r);
  return `
    <section class="card result">
      <div class="result-main">
      <p class="eyebrow">Tug of War result</p>
      ${roundScoreline(game, s.counted, plural(s.counted, 'pull', 'pulls'), log)}
      ${roundRankView(r.leaderboardRank, 'tug')}
      <p class="verdict ${r.isNewBest ? 'win' : ''}">${e(verdict)}</p>
      ${roundHighlights(log)}
      ${resultActions(game, r, log)}
      </div>
      <div class="result-log">${roundTransactions(game, r, log)}</div>
      <div class="result-more">
      ${playerBar(game)}
      ${IS_MAINNET && !game.demo ? '<button class="btn" type="button" data-action="show-leaderboards">Leaderboards</button>' : r.tug ? resultLeaderboard(r.tug, tugScore) : ''}
      ${game.giftPlay ? '' : `<p class="note">${game.settling ? 'Getting the lanes ready for the next round …' : `Balance: ${e(kas(game.balance))}, enough for about ${e(count(pulls, 'pull', 'pulls'))}.`}</p>`}
      ${roundButtons(game, 'sprint')}
      </div>
    </section>`;
}

function galleryResultView(game: Game, r: LastResult, g: GalleryOutcome): string {
  const s = g.score;
  const n = formatNumber;
  const pts = (v: number) => count(v, 'point', 'points');
  let verdict: string;
  if (r.interrupted) verdict = 'The connection dropped during the round. It does not count for the leaderboard.';
  else if (g.isNewBest && g.previousBest !== null) verdict = `New personal best! ${pts(s.points - g.previousBest)} more than before.`;
  else if (g.isNewBest) verdict = 'Your first personal best in the Shooting Gallery.';
  else if (s.points <= 0) verdict = g.previousBest !== null ? `No points this round. Your best: ${pts(g.previousBest)}.` : 'No points this round.';
  else if (IS_MAINNET && !game.demo) verdict = `Your best: ${pts(g.previousBest ?? 0)}.`;
  else if (g.rank !== null) verdict = `Place ${n(g.rank)} on this device. Your best: ${pts(g.previousBest ?? 0)}.`;
  else verdict = `Your best: ${pts(g.previousBest ?? 0)}. You need ${n(Math.max(0, (g.top[g.top.length - 1]?.points ?? 0) - s.points + 1))} more for the leaderboard.`;
  const pulls = game.lanes ? game.lanes.remainingPulls(game.pullFee) : 0;
  const log = buildPullLog(r);
  return `
    <section class="card result">
      <div class="result-main">
      <p class="eyebrow">Shooting Gallery result</p>
      ${roundScoreline(game, s.points, plural(s.points, 'point', 'points'), log)}
      ${roundRankView(r.leaderboardRank, 'gallery')}
      <p class="verdict ${g.isNewBest ? 'win' : ''}">${e(verdict)}</p>
      ${roundHighlights(log)}
      ${resultActions(game, r, log)}
      </div>
      <div class="result-log">${roundTransactions(game, r, log)}</div>
      <div class="result-more">
      ${playerBar(game)}
      ${IS_MAINNET && !game.demo ? '<button class="btn" type="button" data-action="show-leaderboards">Leaderboards</button>' : resultLeaderboard(g, galleryScore, galleryAccuracy)}
      ${game.giftPlay ? '' : `<p class="note">${game.settling ? 'Getting the lanes ready for the next round …' : `Balance: ${e(kas(game.balance))}, enough for about ${e(count(pulls, 'shot', 'shots'))}.`}</p>`}
      ${roundButtons(game, 'gallery')}
      </div>
    </section>`;
}

/** Block Hunt result (ADR 0042): points, hits on golden and own blocks, and how many blocks flew by. */
function blockHuntResultView(game: Game, r: LastResult, h: BlockHuntOutcome): string {
  const s = h.score;
  const n = formatNumber;
  const pts = (v: number) => count(v, 'point', 'points');
  let verdict: string;
  if (r.interrupted) verdict = 'The connection dropped during the round. It does not count for the leaderboard.';
  else if (h.isNewBest && h.previousBest !== null) verdict = `New personal best! ${pts(s.points - h.previousBest)} more than before.`;
  else if (h.isNewBest) verdict = 'Your first personal best in Block Hunt.';
  else if (s.points <= 0) verdict = h.previousBest !== null ? `No points this round. Your best: ${pts(h.previousBest)}.` : 'No points this round.';
  else verdict = `Your best: ${pts(h.previousBest ?? 0)}.`;
  const blocks = r.blocksSeen ?? 0;
  const log = buildPullLog(r);
  const pulls = game.lanes ? game.lanes.remainingPulls(game.pullFee) : 0;
  return `
    <section class="card result">
      <div class="result-main">
      <p class="eyebrow">Block Hunt result</p>
      ${roundScoreline(game, s.points, plural(s.points, 'point', 'points'), log)}
      ${roundRankView(r.leaderboardRank, 'blockhunt')}
      <p class="verdict ${h.isNewBest ? 'win' : ''}">${e(verdict)}</p>
      <dl class="tx-highlights">
        <div><dt>Blocks that flew by</dt><dd>${n(blocks)}</dd></div>
        <div><dt>Hits / shots</dt><dd>${n(s.hits)} / ${n(s.counted)}</dd></div>
        <div><dt>Golden · your own</dt><dd>${n(s.golden)} · ${n(s.own)}</dd></div>
      </dl>
      ${resultActions(game, r, log)}
      <p class="note">${blocks > 0 ? `Kaspa made ${n(blocks)} blocks while you played, and every one was a target. On Bitcoin, with a block about every ten minutes, you would most likely have seen none.` : 'No block arrived during the round.'}${s.blockTimeP50 !== null ? ` Your shots were in a block after ${e(formatMs(s.blockTimeP50))} (median).` : ''}</p>
      </div>
      <div class="result-log">${roundTransactions(game, r, log)}</div>
      <div class="result-more">
      ${playerBar(game)}
      ${IS_MAINNET && !game.demo ? '<button class="btn" type="button" data-action="show-leaderboards">Leaderboards</button>' : resultLeaderboard(h, (x: BlockHuntEntry) => pts(x.points), (x: BlockHuntEntry) => `${n(x.hits)} hits · ${n(x.golden)} golden`)}
      ${game.giftPlay ? '' : `<p class="note">${game.settling ? 'Getting the lanes ready for the next round …' : `Balance: ${e(kas(game.balance))}, enough for about ${e(count(pulls, 'shot', 'shots'))}.`}</p>`}
      ${roundButtons(game, 'blockhunt')}
      </div>
    </section>`;
}

function roundRankView(rank: RoundRankState | undefined, mode: BoardGame): string {
  if (!rank) return '';
  return `<div class="round-rank" data-round-rank role="status">${roundRankText(rank, mode)}</div>`;
}

export function roundRankText(rank: RoundRankState | undefined, mode: BoardGame): string {
  if (rank === 'checking') return '<span>Checking your global rank …</span>';
  if (rank === 'unavailable') return '<span>Rank unavailable. Check the leaderboard shortly.</span>';
  if (!rank) return '';
  const score = mode === 'reflex' ? `${formatNumber(rank.score)} ms` :
    mode === 'gallery' || mode === 'blockhunt' ? count(rank.score, 'point', 'points') : count(rank.score, 'pull', 'pulls');
  return `<strong>Global rank #${formatNumber(rank.rank)}</strong>
    <span>${rank.verified ? '' : 'Provisional · '}${mode === 'reflex' ? 'Best average' : 'Best score'} ${e(score)}</span>`;
}

function roundScoreline(game: Game, score: number, unit: string, log: PullLog): string {
  const transaction = plural(log.accepted, 'transaction', 'transactions');
  return `
    <div class="result-scoreline">
      <div class="big-score"><span class="num">${formatNumber(score)}</span><span class="unit">${e(unit)}</span></div>
      <div class="result-network">
        <strong>${formatNumber(log.accepted)}</strong>
        <span>${game.demo ? 'demo ' : IS_MAINNET ? 'real ' : 'testnet '}${transaction}</span>
        <small>${game.demo ? 'Accepted in simulation' : `Accepted · ${e(NETWORK_LABEL)}`}</small>
      </div>
    </div>`;
}

const STATUS_ORDER: PullStatus[] = ['counted', 'grace', 'late', 'unconfirmed', 'failed'];

function pullTitle(x: PullLogEntry, word: string): string {
  const when = x.blockMs !== null ? `, after ${formatMs(x.blockMs)}` : '';
  const points = roundPoints(x);
  const pts = points === null ? '' : points > 0 ? ` · ${count(points, 'point', 'points')}` : ' · miss';
  return `${word} ${x.n}: ${PULL_STATUS_LABEL[x.status]}${when}${pts} · ${shortTxId(x.txId)}`;
}

function roundPoints(entry: PullLogEntry): number | null {
  return entry.error === null && (entry.status === 'counted' || entry.status === 'grace') ? entry.points : null;
}

function resultActions(game: Game, r: LastResult, log: PullLog): string {
  const input = log.accepted ? shareInputFor(game, r, log) : null;
  const download = r.mode === 'blockhunt' && log.transactions.length > 0;
  if (!input && !download) return '';
  return `
    <div class="row result-actions">
      ${input ? `
      <button class="btn" type="button" data-action="share-result">${canShareImage() ? 'Share result' : 'Download result image'}</button>
      <a class="btn ghost" href="${e(xPostUrl(input))}" target="_blank" rel="noopener">Post on X</a>` : ''}
      ${download ? '<button class="btn ghost" type="button" data-action="pull-log-csv">Download transactions (CSV)</button>' : ''}
    </div>`;
}

/** The three key figures of a round, shown above the pull log. */
function roundHighlights(log: PullLog): string {
  if (!log.transactions.length) return '';
  const n = formatNumber;
  return `
    <dl class="tx-highlights">
      <div><dt>Seen in blocks</dt><dd>${n(log.inBlock)}</dd></div>
      <div><dt>Median time to block</dt><dd>${e(formatMs(log.medianMs))}</dd></div>
      <div><dt>Peak sent / sec</dt><dd>${n(log.peakPerSecond)}</dd></div>
    </dl>`;
}

/** Pull log: one box and one entry per transaction, to verify in the explorer. */
function roundTransactions(game: Game, r: LastResult, log: PullLog): string {
  if (!log.transactions.length) return '<p class="note">No transactions were sent this round.</p>';
  const demo = game.demo;
  const shots = r.mode !== 'sprint';
  const one = shots ? 'Shot' : 'Pull';
  const linked = (x: PullLogEntry) => !demo && x.submitted;
  const dots = log.transactions
    .map((x) => {
      const attrs = `class="tx${roundPoints(x) ? ' scored' : ''}" data-s="${x.status}" data-t="${Math.round(x.sentMs)}" title="${e(pullTitle(x, one))}"`;
      return linked(x) ? `<a ${attrs} href="${e(EXPLORER.tx(x.txId))}" target="_blank" rel="noopener" tabindex="-1" aria-hidden="true"></a>` : `<i ${attrs} aria-hidden="true"></i>`;
    })
    .join('');
  const seen = new Set(log.transactions.map((x) => x.status));
  const legend =
    STATUS_ORDER.filter((st) => seen.has(st))
      .map((st) => `<span><i class="tx" data-s="${st}"></i>${e(PULL_STATUS_LABEL[st])}</span>`)
      .join('') + (shots && log.transactions.some(roundPoints) ? '<span><i class="tx scored" data-s="counted"></i>scoring hit</span>' : '');
  const rows = log.transactions
    .map((x) => {
      const tx = linked(x) ? `<a href="${e(EXPLORER.tx(x.txId))}" target="_blank" rel="noopener" title="${e(x.txId)}">${e(shortTxId(x.txId))}</a>` : `<span title="${e(x.txId)}">${e(shortTxId(x.txId))}</span>`;
      const daa = x.blockDaa === null ? '–' : x.blockDaa.toString();
      const block = x.blockHash && !demo ? `<a href="${e(EXPLORER.block(x.blockHash))}" target="_blank" rel="noopener">${e(daa)}</a>` : e(daa);
      const status = x.error ? `<span title="${e(x.error)}">${e(PULL_STATUS_LABEL[x.status])}</span>` : e(PULL_STATUS_LABEL[x.status]);
      const pts = shots ? `<td>${roundPoints(x) ?? '–'}</td>` : '';
      return `<tr data-s="${x.status}"><td>${x.n}</td><td>${e(formatNumber(x.sentMs / 1000, 1))} s</td><td class="mono">${tx}</td><td class="mono">${block}</td><td>${e(formatMs(x.blockMs))}</td>${pts}<td>${status}</td></tr>`;
    })
    .join('');
  const n = formatNumber;
  const unconfirmed = log.accepted - log.inBlock;
  const unknown = log.transactions.length - log.accepted - log.failed;
  const late = log.transactions.filter((x) => x.status === 'late').length;
  const grace = log.transactions.filter((x) => x.status === 'grace').length;
  const gallery = r.gallery?.score;
  const actions = [
    r.mode !== 'blockhunt' ? '<button class="btn ghost" type="button" data-action="pull-log-csv">Download as CSV</button>' : '',
    game.wallet && !demo ? `<a class="btn ghost" href="${e(EXPLORER.address(game.wallet.address))}" target="_blank" rel="noopener">Session wallet in explorer</a>` : '',
    game.giftPlay && !demo ? `<a class="btn ghost" href="${e(EXPLORER.address(game.giftPlay.wallet.address))}" target="_blank" rel="noopener">Gift lanes in explorer</a>` : '',
  ].join('');
  return `
    <details class="txlist">
      <summary>View transactions and stats</summary>
      <p class="note">${demo ? 'Each square is a transaction in this simulated round.' : 'Each square is one transaction. Linked squares open the transaction in the explorer.'}</p>
      <div class="tx-grid">${dots}</div>
      <p class="tx-legend">${legend}</p>
      <table class="facts">
        <tr><th scope="row">Player inputs</th><td>${n(log.presses)}</td></tr>
        <tr><th scope="row">Unique transactions created</th><td>${n(log.transactions.length)}</td></tr>
        ${log.transactions.length !== log.entries.length ? `<tr><th scope="row">Send attempts including retries</th><td>${n(log.entries.length)}</td></tr>` : ''}
        <tr><th scope="row">Blocks with your transactions</th><td>${log.blocks === null ? '–' : n(log.blocks)}</td></tr>
        ${grace ? `<tr><th scope="row">In a block during the grace period</th><td>${n(grace)}</td></tr>` : ''}
        ${late ? `<tr><th scope="row">In a block outside the scoring window</th><td>${n(late)}</td></tr>` : ''}
        ${unconfirmed ? `<tr><th scope="row">Accepted, no block seen</th><td>${n(unconfirmed)}</td></tr>` : ''}
        ${log.failed ? `<tr><th scope="row">Submission errors</th><td>${n(log.failed)}</td></tr>` : ''}
        ${unknown ? `<tr><th scope="row">No submission result yet</th><td>${n(unknown)}</td></tr>` : ''}
        <tr><th scope="row">Fastest time to block</th><td>${e(formatMs(log.fastestMs))}</td></tr>
        <tr><th scope="row">Time to block (95th percentile)</th><td>${e(formatMs(log.p95Ms))}</td></tr>
        <tr><th scope="row">Estimated round fees</th><td>${e(kas(r.feesSompi, 5))}</td></tr>
        <tr><th scope="row">Scoring window (DAA)</th><td class="mono">${r.window.start} – ${r.window.graceEnd - 1n}</td></tr>
        ${gallery ? `<tr><th scope="row">Hits</th><td>${n(gallery.hits)} of ${e(count(gallery.counted, 'shot', 'shots'))} (${n(gallery.accuracy * 100)} %)</td></tr>
        <tr><th scope="row">Bullseyes</th><td>${n(gallery.bullseyes)}</td></tr>` : ''}
      </table>
      ${log.presses > log.entries.length ? `<p class="note">KasGames sends at most ${1000 / MIN_PULL_INTERVAL_MS} per second and ${MAX_PULLS_PER_ROUND} per round.</p>` : ''}
      <h3 id="round-tx-title" class="lb-title">${e(count(log.transactions.length, 'transaction', 'transactions'))} from this round</h3>
      <div class="tx-table-wrap" role="region" aria-labelledby="round-tx-title" tabindex="0">
          <table class="txtable">
            <thead><tr><th>#</th><th>Sent</th><th>Transaction ID</th><th>Block (DAA)</th><th>Time to block</th>${shots ? '<th>Points</th>' : ''}<th>Status</th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
      </div>
      ${actions ? `<div class="row">${actions}</div>` : ''}
      <p class="note">${
        demo
          ? 'This round used the simulated chain. On Mainnet, accepted transactions link to the explorer.'
          : r.mode === 'blockhunt'
            ? `Every shot carries the start of the target's block hash in the payload, e.g. <span class="mono">${e(blockHuntPayload('a3f9'))}</span> (hex in the explorer: <span class="mono">${e(toHex(blockHuntPayload('a3f9')))}</span>), a hit on a block with your own hit <span class="mono">${e(blockHuntPayload('2ca8', true))}</span>, a miss <span class="mono">${e(blockHuntPayload(null))}</span>${IS_MAINNET ? ', each followed by the round commitment for the public leaderboard' : ''}. The session wallet lists every transaction of this session.`
          : shots
            ? `Every shot carries its points in the payload, e.g. <span class="mono">${e(shotPayload(24))}</span> (hex in the explorer: <span class="mono">${e(toHex(shotPayload(24)))}</span>). The session wallet lists every transaction of this session.`
            : `Every pull carries the tag <span class="mono">${e(SPRINT_PULL_PAYLOAD)}</span> in its payload (hex in the explorer: <span class="mono">${e(toHex(SPRINT_PULL_PAYLOAD))}</span>). The session wallet lists every pull of every round in this session.`
      }</p>
    </details>`;
}

export function doneView(game: Game): string {
  const p = game.lastPayout;
  if (!p) return homeView(game);
  return `
    <section class="card done">
      <p class="eyebrow">Session ended</p>
      <h2>${e(kas(BigInt(p.amount)))} paid out</h2>
      <p>The remaining balance is on its way to <span class="mono">${e(shortAddress(p.to))}</span>.</p>
      <ul class="small-list">
        ${p.txIds.map((id) => (game.demo ? `<li class="mono">Transaction ${e(shortTxId(id))} (demo)</li>` : `<li><a href="${e(EXPLORER.tx(id))}" target="_blank" rel="noopener">Transaction ${e(shortTxId(id))}</a></li>`)).join('')}
      </ul>
      <div class="row">
        <button class="btn primary" type="button" data-action="start">New session</button>
        <button class="btn ghost" type="button" data-action="home">Home</button>
      </div>
    </section>`;
}

// ---------- Gifts (ADR 0040) ----------

function giftSteps(): string {
  return `<ol class="steps">
          <li><b>Deposit exactly ${e(kas(DEPOSIT_SOMPI, 0))}.</b> KasGames locks it in gift lanes that can only play or go back to you.</li>
          <li><b>Send the link to a friend.</b> They play one round, no wallet needed.</li>
          <li><b>The rest comes back to you</b> right after the round, or after ${GIFT_DAYS} days if the link is never used. You can also take it back any time.</li>
        </ol>`;
}

/** When the gift lets anyone return it, estimated at ten blocks per second from now. */
function giftUntil(game: Game, deadline: bigint): string {
  const seconds = Number(deadline - game.chain.daa) / 10;
  if (!Number.isFinite(seconds) || seconds <= 0) return 'expired';
  return `open until ${formatDateTime(Date.now() + seconds * 1000)}`;
}

function openGiftsCard(game: Game): string {
  const gifts = game.openGifts.filter((g) => g.balance === null || g.balance > 0n);
  if (!gifts.length) return '';
  const rows = gifts
    .map((g) => {
      const deadline = BigInt(g.session.gift?.deadline ?? '0');
      return `<li>
        <span><b>${g.balance === null ? 'Gift' : e(kas(g.balance))}</b> · ${e(g.expired ? 'expired, going back to you' : giftUntil(game, deadline))}</span>
        <span class="row">
          ${g.link && !g.expired ? `<button class="btn" type="button" data-action="copy-gift-link" data-link="${e(g.link)}">Copy link</button>` : ''}
          <button class="btn ghost" type="button" data-action="take-back-gift" data-id="${e(g.session.id)}" ${game.busy ? 'disabled' : ''}>Take back</button>
        </span>
      </li>`;
    })
    .join('');
  return `
    <section class="card gift-list" aria-labelledby="gifts-title">
      <h2 id="gifts-title">Your gifts</h2>
      <p class="note">Gifts funded in this browser. Unplayed gifts can be taken back any time.</p>
      <ul>${rows}</ul>
    </section>`;
}

export function giftCreatedView(game: Game): string {
  const link = game.giftLink ?? '';
  return `
    <section class="card step gift-created">
      <p class="eyebrow">Gift a round · step 3 of 3</p>
      <h2>Your gift is ready</h2>
      <p>Send this link to a friend. They can play one round of KasGames with it, no wallet needed. Right after the round, everything left goes back to you.</p>
      <label for="gift-link">Gift link</label>
      <input id="gift-link" class="mono" readonly value="${e(link)}">
      <div class="row">
        <button class="btn primary" type="button" data-action="copy-gift-link" data-link="${e(link)}">Copy link</button>
        ${typeof navigator !== 'undefined' && 'share' in navigator ? `<button class="btn" type="button" data-action="share-gift-link" data-link="${e(link)}">Share</button>` : ''}
        <button class="btn ghost" type="button" data-action="home">${game.returnsToPlay ? 'Continue playing' : 'Done'}</button>
      </div>
      <ul class="small-list">
        <li>Anyone with the link can play this one round, so send it only to the person it is for.</li>
        <li>The link can never take the KAS: every pull has to go back into the gift lanes, and the rest can only go to your address.</li>
        <li>Unused gifts go back to you after ${GIFT_DAYS} days. You can take one back earlier under Your gifts.</li>
      </ul>
    </section>`;
}

export function giftView(game: Game): string {
  const play = game.giftPlay;
  if (!play) return homeView(game);
  const from = play.data.senderName || 'A friend';
  let body: string;
  switch (play.state) {
    case 'checking':
      body = '<p class="wait"><span class="spin" aria-hidden="true"></span>Checking the gift on Kaspa …</p>';
      break;
    case 'ready':
      body = `
        <p class="lead">Every pull, shot and tap is a real Kaspa transaction, paid by the gift. After one round, everything left goes back to ${e(from)}.</p>
        <label for="gift-name">Your name for the leaderboard (optional)</label>
        <input id="gift-name" maxlength="${NAME_MAX}" autocomplete="nickname" spellcheck="false" placeholder="e.g. Satoshi" value="${e(game.playerName === 'Guest' ? '' : game.playerName)}" ${game.nameError ? 'aria-invalid="true"' : ''}>
        ${game.nameError ? `<p class="field-error" role="alert">${e(game.nameError)}</p>` : ''}
        <h3 class="lb-title">Choose your game</h3>
        ${modePicker(game)}`;
      break;
    case 'empty':
      body = `<p>This gift has already been played or taken back.</p>${ownKasButtons()}`;
      break;
    case 'expired':
      body = `<p>This gift has expired. Its KAS are going back to ${e(from)}.</p>${ownKasButtons()}`;
      break;
    default:
      body = `<p class="field-error">${e(play.error ?? 'The gift could not be opened.')}</p>${ownKasButtons()}`;
  }
  return `
    <section class="card gift-open" aria-labelledby="gift-title">
      <p class="eyebrow">A gift</p>
      <h1 id="gift-title">${e(from)} gifted you a round of KasGames</h1>
      ${body}
    </section>`;
}

function ownKasButtons(): string {
  return `
      <div class="row">
        <button class="btn primary" type="button" data-action="start">Play with your own KAS</button>
        <a class="btn ghost" href="https://kaspalinks.com/what-is-kaspa#wallets" target="_blank" rel="noopener">Get a Kaspa wallet</a>
      </div>`;
}

function giftAfterRound(game: Game): string {
  const play = game.giftPlay!;
  const from = play.data.senderName || 'your friend';
  const status =
    play.state === 'returned'
      ? `<p class="verdict win">${e(kas(play.returned))} went back to ${e(from)}. Thanks for playing!</p>`
      : play.state === 'error'
        ? `<p class="field-error">${e(play.error ?? '')}</p>`
        : `<p class="wait"><span class="spin" aria-hidden="true"></span>Sending the rest back to ${e(from)} …</p>`;
  return `
      ${status}
      <p class="note">That was your gift round. Liked it? Play as many rounds as you want with your own ${e(kas(DEPOSIT_SOMPI, 0))}; the rest always comes back to you.</p>
      ${ownKasButtons()}`;
}

// ---------- Reflex (ADR 0041) ----------

export function reflexResultView(game: Game): string {
  const r = game.lastReflex;
  if (!r) return readyView(game);
  const n = formatNumber;
  const b = r.board;
  const mainnet = IS_MAINNET && !game.demo;
  let verdict: string;
  if (!b.entry) verdict = 'No valid tap this round, so it does not count for the leaderboard.';
  else if (b.isNewBest && b.previousBest !== null) verdict = `New personal best! ${n(b.previousBest - r.avgMs)} ms faster than before.`;
  else if (b.isNewBest) verdict = 'Your first Reflex result.';
  else verdict = `Your best: ${n(b.previousBest ?? r.avgMs)} ms average.`;
  const valid = r.tries.filter((t) => t.reactionMs !== null);
  const blocksDuring = valid.length ? valid.reduce((s, t) => s + t.blocksDuring, 0) / valid.length : 0;
  const rows = r.tries
    .map((t) => {
      const reaction = t.falseStart ? 'too early' : t.missed ? 'missed' : `${n(t.reactionMs ?? 0)} ms`;
      const tx = !t.txId
        ? '–'
        : game.demo
          ? `<span class="mono">${e(shortTxId(t.txId))}</span>`
          : `<a class="mono" href="${e(EXPLORER.tx(t.txId))}" target="_blank" rel="noopener">${e(shortTxId(t.txId))}</a>`;
      const block = t.error ? `<span title="${e(t.error)}">failed</span>` : t.txId ? e(formatMs(t.blockMs)) : '–';
      return `<tr><td>${t.n}</td><td>${e(reaction)}</td><td>${t.reactionMs === null ? '–' : n(t.blocksDuring)}</td><td>${block}</td><td>${tx}</td></tr>`;
    })
    .join('');
  const kaspaLine =
    r.medianBlockMs === null
      ? ''
      : `<p class="note">While you reacted, Kaspa made ${n(blocksDuring, 1)} blocks on average, and it put each of your taps into a block after ${e(formatMs(r.medianBlockMs))} (median).</p>`;
  const example = reflexPayload(valid[0]?.reactionMs ?? 243);
  const payloadNote = game.demo
    ? 'This round used the simulated chain. On Mainnet, accepted transactions link to the explorer.'
    : `Every tap carries its reaction in the payload, e.g. <span class="mono">${e(example)}</span> (hex in the explorer: <span class="mono">${e(toHex(example))}</span>)${IS_MAINNET ? ', followed by the round commitment for the public leaderboard' : ''}. ${game.giftPlay ? 'The gift lanes list every transaction of this gift.' : 'The session wallet lists every transaction of this session.'}`;
  return `
    <section class="card result">
      <div class="result-main">
      <p class="eyebrow">Reflex result</p>
      <div class="result-scoreline">
        <div class="big-score"><span class="num">${n(r.avgMs)}</span><span class="unit">ms average reaction</span></div>
        <div class="result-network">
          <strong>${n(r.transactions)}</strong>
          <span>${game.demo ? 'demo ' : IS_MAINNET ? 'real ' : 'testnet '}${plural(r.transactions, 'transaction', 'transactions')}</span>
          <small>${game.demo ? 'Accepted in simulation' : `Accepted · ${e(NETWORK_LABEL)}`}</small>
        </div>
      </div>
      ${roundRankView(r.leaderboardRank, 'reflex')}
      <p class="verdict ${b.isNewBest ? 'win' : ''}">${e(verdict)}</p>
      <dl class="tx-highlights">
        <div><dt>Fastest reaction</dt><dd>${r.bestMs === null ? '–' : `${n(r.bestMs)} ms`}</dd></div>
        <div><dt>Median time to block</dt><dd>${e(formatMs(r.medianBlockMs))}</dd></div>
        <div><dt>Too early or missed</dt><dd>${n(r.falseStarts + r.missed)} × ${n(REFLEX_PENALTY_MS)} ms</dd></div>
      </dl>
      ${kaspaLine}
      </div>
      <div class="result-log">
        <h3 class="lb-title">Your ${REFLEX_TRIES_LABEL} tries</h3>
        <div class="tx-table-wrap" role="region" aria-label="Reflex tries" tabindex="0">
          <table class="txtable">
            <thead><tr><th>#</th><th>Reaction</th><th>Blocks meanwhile</th><th>In a block after</th><th>Transaction</th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
        <div class="row">
          <button class="btn ghost" type="button" data-action="reflex-csv">Download as CSV</button>
          ${game.demo ? '' : game.giftPlay
            ? `<a class="btn ghost" href="${e(EXPLORER.address(game.giftPlay.wallet.address))}" target="_blank" rel="noopener">Gift lanes in explorer</a>`
            : game.wallet ? `<a class="btn ghost" href="${e(EXPLORER.address(game.wallet.address))}" target="_blank" rel="noopener">Session wallet in explorer</a>` : ''}
        </div>
        <p class="note">${payloadNote}</p>
      </div>
      <div class="result-more">
      ${playerBar(game)}
      ${mainnet ? '<button class="btn" type="button" data-action="show-leaderboards">Leaderboards</button>' :
        b.top.length ? resultLeaderboard(b, (x: ReflexEntry) => `${n(x.avgMs)} ms`, (x: ReflexEntry) => `best ${n(x.bestMs)} ms`) : ''}
      ${game.giftPlay ? giftAfterRound(game) : `
      <div class="row">
        <button class="btn primary big" type="button" data-action="reflex-start" ${game.canPlayAnotherRound ? '' : 'disabled'}>Play again</button>
        <button class="btn" type="button" data-action="overview">Choose game</button>
        <button class="btn ghost" type="button" data-action="end" ${game.settling ? 'disabled' : ''}>End and pay out</button>
      </div>`}
      </div>
    </section>`;
}

const REFLEX_TRIES_LABEL = 'ten';
