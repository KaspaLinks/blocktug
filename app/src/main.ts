import './styles.css';
import { Game } from './game/game';
import { resumeRoundReports } from './game/communityStats';
import { mountApp } from './ui/app';
import { GIFT_LINK_PREFIX, parseGiftFragment } from './gift/gift';

const GIFT_KEY = 'kasgames-gift';

/**
 * ADR 0040: a gift link carries its key after `#`. Take it out of the address bar at once (so it is not
 * shared by accident) and keep it for this tab only, so a reload during the round still finds it.
 */
function takeGiftFragment(): string | null {
  let fragment: string | null = null;
  try {
    if (location.hash.startsWith(GIFT_LINK_PREFIX)) {
      fragment = location.hash;
      sessionStorage.setItem(GIFT_KEY, fragment);
      history.replaceState(null, '', location.pathname + location.search);
    } else {
      fragment = sessionStorage.getItem(GIFT_KEY);
    }
  } catch {
    // storage blocked: the gift works for this page view only
  }
  return fragment;
}

/** Preview switch: `?gifts=1` turns a feature on in this browser, `=0` off. */
function switchOn(params: URLSearchParams, name: string): boolean {
  const key = `kasgames-${name}`;
  try {
    if (params.get(name) === '1') localStorage.setItem(key, '1');
    if (params.get(name) === '0') localStorage.removeItem(key);
    return localStorage.getItem(key) === '1';
  } catch {
    return params.get(name) === '1';
  }
}

async function start(root: HTMLElement): Promise<void> {
  let game: Game;
  const params = new URLSearchParams(location.search);
  // Dev server only: ?demo plays a whole session against a simulated chain. The branch is dropped from the build.
  if (import.meta.env.DEV && params.has('demo')) {
    const { clearDemoSessions, createDemoGame } = await import('./dev/demoChain');
    await clearDemoSessions();
    const demo = createDemoGame(params);
    game = demo.game;
    (window as unknown as { __blocktugDemo: unknown }).__blocktugDemo = demo.chain;
  } else {
    game = new Game();
  }
  game.giftsEnabled = switchOn(params, 'gifts');
  const giftFragment = takeGiftFragment();
  mountApp(root, game);
  // A finished gift is not reopened on the next reload
  game.subscribe(() => {
    const state = game.giftPlay?.state;
    if (state === 'returned' || state === 'empty' || state === 'expired') {
      try {
        sessionStorage.removeItem(GIFT_KEY);
      } catch {
        // nothing stored
      }
    }
  });
  window.addEventListener('hashchange', () => {
    const fragment = takeGiftFragment();
    const data = fragment ? parseGiftFragment(fragment) : null;
    if (data && !game.round) void game.openGift(data);
  });
  // Dev server only: make the state inspectable in the console.
  if (import.meta.env.DEV) (window as unknown as { __blocktug: Game }).__blocktug = game;
  await game.boot();
  const gift = giftFragment ? parseGiftFragment(giftFragment) : null;
  if (gift) await game.openGift(gift);
  if (!game.demo && game.view.kind !== 'blocked') resumeRoundReports();
}

const root = document.getElementById('app');
if (location.hash === '#leaderboards') {
  location.replace(`./leaderboards/${import.meta.env.DEV ? location.search : ''}`);
} else if (root) {
  start(root).catch((err: unknown) => console.error('[kasgames] start failed', err));
}
