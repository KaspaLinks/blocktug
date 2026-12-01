import './styles.css';
import { IS_MAINNET } from './config';
import { boardGameOf, leaderboardsView, renderPublicLeaderboards } from './ui/leaderboards';

const demo = import.meta.env.DEV && new URLSearchParams(location.search).has('demo');
const board = document.getElementById('board-grid');
if (board) {
  if (IS_MAINNET && !demo) {
    const url = new URL(location.href);
    const game = boardGameOf(url.searchParams.get('game'));
    void renderPublicLeaderboards(board, game, 1, (selected) => {
      url.searchParams.set('game', selected);
      history.replaceState(null, '', url);
    });
  } else {
    const description = document.getElementById('board-description');
    if (description) description.textContent = 'Top scores saved in this browser.';
    board.innerHTML = leaderboardsView(demo ? 'demo' : undefined);
  }
}

if (demo) {
  const back = document.querySelector<HTMLAnchorElement>('#board-back');
  if (back) back.search = location.search;
}
