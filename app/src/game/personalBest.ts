// Personal best (glossary, ADR 0023): best own result per player name and game, only in this browser.
// In Tug of War (sprint) it pulls the other side of the rope.
import { DEFAULT_PERSONAL_BEST, NETWORK } from '../config';
import { claimUnnamed, GALLERY_BOARD } from './localBoard';
import { nameKey } from './playerName';

type BestGame = 'sprint' | 'gallery';

const bestKey = (game: BestGame, network: string) => (game === 'sprint' ? `blocktug-best-v2-${network}` : `blocktug-gallery-best-${network}`);
/** Before ADR 0023: one number per browser */
const legacySprintKey = (network: string) => `blocktug-best-${network}`;

function loadMap(game: BestGame, network: string): Record<string, number> {
  try {
    const raw = localStorage.getItem(bestKey(game, network));
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {};
    const map: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) if (typeof v === 'number' && Number.isFinite(v) && v > 0) map[k] = v;
    return map;
  } catch {
    return {};
  }
}

function saveMap(game: BestGame, network: string, map: Record<string, number>): void {
  try {
    localStorage.setItem(bestKey(game, network), JSON.stringify(map));
  } catch {
    // Storage not available
  }
}

function bestOf(game: BestGame, name: string, network: string): number | null {
  const key = nameKey(name);
  return key ? (loadMap(game, network)[key] ?? null) : null;
}

/** Stores `value` as the personal best if it is the first or a better one. */
function record(game: BestGame, value: number, name: string, network: string): { previous: number | null; isNewBest: boolean } {
  const key = nameKey(name);
  const map = loadMap(game, network);
  const previous = key ? (map[key] ?? null) : null;
  const isNewBest = !!key && value > 0 && (previous === null || value > previous);
  if (isNewBest) {
    map[key] = value;
    saveMap(game, network, map);
  }
  return { previous, isNewBest };
}

/**
 * ADR 0023: personal best and leaderboard entries from before player names existed are taken over by the first name on this device.
 * Runs every time a name is set, but only does something the first time.
 */
export function claimLegacyBests(name: string, network: string = NETWORK): void {
  const key = nameKey(name);
  if (!key) return;
  try {
    const raw = localStorage.getItem(legacySprintKey(network));
    if (raw !== null) {
      const pulls = Number.parseInt(raw, 10);
      if (Number.isFinite(pulls) && pulls > 0) record('sprint', pulls, name, network);
      localStorage.removeItem(legacySprintKey(network));
    }
  } catch {
    // Storage not available
  }
  const unnamed = claimUnnamed(GALLERY_BOARD, name, network);
  const best = Math.max(0, ...unnamed.map((e) => e.points));
  if (best > 0) record('gallery', best, name, network);
}

export interface PersonalBest {
  pulls: number;
  /** false while this name has no sprint of its own yet and the starting value applies */
  own: boolean;
}

export function loadPersonalBest(name: string, network: string = NETWORK): PersonalBest {
  const pulls = bestOf('sprint', name, network);
  return pulls !== null ? { pulls, own: true } : { pulls: DEFAULT_PERSONAL_BEST, own: false };
}

export function recordSprint(pulls: number, name: string, network: string = NETWORK): { previous: PersonalBest; isNewBest: boolean } {
  const { previous, isNewBest } = record('sprint', pulls, name, network);
  return { previous: previous !== null ? { pulls: previous, own: true } : { pulls: DEFAULT_PERSONAL_BEST, own: false }, isNewBest };
}

/** Personal best in the Shooting Gallery (points), null before this name's first round */
export function loadGalleryBest(name: string, network: string = NETWORK): number | null {
  return bestOf('gallery', name, network);
}

export function recordGalleryBest(points: number, name: string, network: string = NETWORK): { previousBest: number | null; isNewBest: boolean } {
  const { previous, isNewBest } = record('gallery', points, name, network);
  return { previousBest: previous, isNewBest };
}
