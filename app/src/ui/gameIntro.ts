// Game intros: three or four short steps before a player's first round of a game, so they know what
// they see and what counts before they start (ADR 0043). Later rounds open a short summary with a way
// back into the steps.
import { HUNT_POINTS } from '../game/blockHunt';
import { REFLEX_IMAGE, gameGuides } from './roundIntro';

export type IntroGame = 'gallery' | 'sprint' | 'reflex' | 'blockhunt';

const seenKey = (game: IntroGame) => `blocktug-${game}-intro-seen`;

export function loadIntroSeen(game: IntroGame): boolean {
  try {
    return localStorage.getItem(seenKey(game)) === '1';
  } catch {
    return false;
  }
}

export function saveIntroSeen(game: IntroGame): void {
  try {
    localStorage.setItem(seenKey(game), '1');
  } catch {
    // private mode: the intro shows again next time
  }
}

// ---------- Drawings (640 × 320, like the game cards) ----------

const svg = (body: string) =>
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 320"><rect width="640" height="320" fill="#0b1215"/>${body}</svg>`);
const text = (x: number, y: number, value: string, fill = '#ffffff', size = 22, weight = 800) =>
  `<text x="${x}" y="${y}" text-anchor="middle" font-family="system-ui,sans-serif" font-size="${size}" font-weight="${weight}" fill="${fill}">${value}</text>`;
const block = (x: number, y: number, fill: string, label: string, size = 52) =>
  `<g transform="translate(${x} ${y})"><rect x="${-size / 2}" y="${-size / 2}" width="${size}" height="${size}" rx="8" fill="${fill}"/><text y="6" text-anchor="middle" font-family="ui-monospace,monospace" font-size="15" font-weight="700" fill="#0b1215">${label}</text></g>`;
const arrow = (x1: number, x2: number, y: number, color: string) =>
  `<path d="M${x1} ${y}H${x2 - 12}" stroke="${color}" stroke-width="3" stroke-dasharray="6 6"/><path d="M${x2} ${y}l-14-9v18z" fill="${color}"/>`;
const glow = (id: string, blur: number) =>
  `<defs><filter id="${id}"><feGaussianBlur stdDeviation="${blur}" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>`;
const target = (x: number, y: number, r: number) =>
  [1, 0.8, 0.6, 0.4, 0.2].map((k, i) => `<circle cx="${x}" cy="${y}" r="${r * k}" fill="${i % 2 ? '#f5efe1' : '#c93b3b'}"/>`).join('');
const crosshair = (x: number, y: number, r = 36) =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="none" stroke="#fff" stroke-width="3"/><path d="M${x} ${y - r - 12}v18M${x} ${y + r - 6}v18M${x - r - 12} ${y}h18M${x + r - 6} ${y}h18" stroke="#fff" stroke-width="3"/>`;
const blocks = (y: number, n: number, color = '#5b6b70', from = 60) =>
  Array.from({ length: n }, (_, i) => `<rect x="${from + i * 52}" y="${y}" width="38" height="16" rx="4" fill="${color}"/>`).join('');

const GREY = '#5b6b70';
const GREEN = '#49eacb';
const GOLD = '#f2b632';
const YELLOW = '#f2b632';
const DIM = '#80959b';

interface IntroStep {
  title: string;
  image: string;
  alt: string;
  lines: string[];
}

interface Intro {
  title: string;
  steps: readonly IntroStep[];
  /** Short summary for players who have seen the steps */
  summary: { image: string; alt: string; rules: string[] };
  /** The button that starts a round of this game */
  start: string;
}

const roundStart = (mode: 'gallery' | 'sprint' | 'blockhunt') => `data-action="round" data-mode="${mode}"`;

export const INTROS: Record<IntroGame, Intro> = {
  gallery: {
    title: 'Shooting Gallery',
    start: roundStart('gallery'),
    summary: { image: gameGuides.gallery.image, alt: gameGuides.gallery.alt, rules: [gameGuides.gallery.controls, gameGuides.gallery.scoring] },
    steps: [
      {
        title: 'Shoot the moving targets',
        image: gameGuides.gallery.image,
        alt: gameGuides.gallery.alt,
        lines: [
          'Three rows of targets move along the booth and bob up and down. Tap or click a target to shoot it.',
          'A round lasts 30 seconds. Shoot as many points as you can.',
        ],
      },
      {
        title: 'Aim for the center and the top row',
        image: svg(
          target(170, 150, 90) + text(170, 290, 'center 10 · outer ring 2', '#ffffff', 18, 700) +
            target(420, 70, 26) + text(500, 78, '×3', GOLD, 24) +
            target(420, 160, 34) + text(500, 168, '×2', '#ffffff', 24) +
            target(420, 260, 42) + text(500, 268, '×1', DIM, 24),
        ),
        alt: 'A target with rings, and three rows: the small top row counts three times, the middle row twice.',
        lines: [
          'The center ring is worth 10 points, the rings outside it 8, 6, 4 and 2.',
          'The small, fast targets in the top row count three times, the middle row twice. A bullseye up there is 30 points.',
        ],
      },
      {
        title: 'Every shot is a transaction',
        image: svg(
          target(170, 160, 60) + crosshair(170, 160, 30) +
            arrow(270, 420, 160, GREEN) + text(520, 150, 'in a block', GREEN, 20, 700) + text(520, 178, 'after 0.6 s ✓', GREEN, 20, 700) +
            text(170, 270, 'your shot flies …', DIM, 18, 600) + text(520, 230, 'the target falls, points count', '#ffffff', 16, 600),
        ),
        alt: 'A shot at a target, then: in a block after 0.6 seconds, the target falls.',
        lines: [
          'Your hit is decided the moment you click, and your shot goes out as a real Kaspa transaction.',
          'The target falls and the points count once Kaspa puts the shot into a block, usually in less than a second.',
        ],
      },
      {
        title: 'Shots come back with Kaspa',
        image: svg(
          Array.from({ length: 9 }, (_, i) => `<rect x="${92 + i * 52}" y="110" width="36" height="60" rx="10" fill="${i < 6 ? GREEN : '#22323a'}"/>`).join('') +
            text(320, 220, 'Shots ready: 6', '#ffffff', 24) + text(320, 256, 'a shot comes back when Kaspa confirms it', DIM, 18, 600),
        ),
        alt: 'Six of nine shots ready; a shot comes back when Kaspa confirms it.',
        lines: [
          'You have a few shots ready at a time. Each one comes back as soon as Kaspa confirms it, so the faster Kaspa is, the faster you can shoot.',
          'At most 10 shots per second and 300 per round. Ready?',
        ],
      },
    ],
  },

  sprint: {
    title: 'Tug of War',
    start: roundStart('sprint'),
    summary: { image: gameGuides.sprint.image, alt: gameGuides.sprint.alt, rules: [gameGuides.sprint.controls, gameGuides.sprint.scoring] },
    steps: [
      {
        title: 'Pull against your best',
        image: gameGuides.sprint.image,
        alt: gameGuides.sprint.alt,
        lines: [
          'Your teal team pulls against a grey team. The grey team pulls at the pace of your personal best.',
          'Without a best of your own yet, it pulls 150 times in the round: the starting value to beat.',
        ],
      },
      {
        title: 'Every pull is a transaction',
        image: svg(
          `<rect x="200" y="90" width="240" height="90" rx="16" fill="${GREEN}"/>` + text(320, 148, 'PULL', '#062a24', 40, 900) +
            text(320, 230, 'or press Space', DIM, 20, 600) + text(320, 280, 'one press = one Kaspa transaction', '#ffffff', 20, 700),
        ),
        alt: 'A big Pull button: one press is one Kaspa transaction.',
        lines: [
          'Tap Pull or press Space as fast as you can. Every press sends a real Kaspa transaction.',
          'At most 10 pulls per second count, and 300 per round.',
        ],
      },
      {
        title: 'The rope moves with the blocks',
        image: svg(
          `<path d="M60 130H580" stroke="#d6a45e" stroke-width="10" stroke-linecap="round"/><rect x="330" y="105" width="10" height="50" fill="#fff"/>` +
            text(150, 100, 'you', GREEN, 22) + text(500, 100, 'your best', DIM, 22) +
            blocks(210, 10) + `<rect x="216" y="210" width="38" height="16" rx="4" fill="${GREEN}"/><rect x="372" y="210" width="38" height="16" rx="4" fill="${GREEN}"/>` +
            text(320, 270, 'a pull counts when it is in a block', '#ffffff', 18, 700),
        ),
        alt: 'The rope with the flag near the middle; below it a band of blocks, two of them with your pulls.',
        lines: [
          'A pull counts when Kaspa puts it into a block. Only then does the rope move your way.',
          'The band below the rope shows the blocks as they arrive, with your pulls lit up.',
        ],
      },
      {
        title: 'Win the round',
        image: svg(text(320, 130, 'more pulls than your best', '#ffffff', 28) + text(320, 190, '= new personal best', GREEN, 28) + text(320, 260, '30 seconds', DIM, 22, 700)),
        alt: 'More pulls than your best is a new personal best. 30 seconds.',
        lines: [
          'A round lasts 30 seconds, plus a moment for the last pulls to land in a block.',
          'Get more pulls into blocks than your best, and you set a new one. Ready?',
        ],
      },
    ],
  },

  reflex: {
    title: 'Reflex',
    start: 'data-action="reflex-start"',
    summary: {
      image: REFLEX_IMAGE,
      alt: 'A green pad that says TAP.',
      rules: [
        'Ten tries. When the pad turns green, tap it or press Space as fast as you can. Too early or too late counts one second.',
        'Every valid tap is a real Kaspa transaction. You see your reaction next to the time Kaspa needed to put that tap into a block.',
      ],
    },
    steps: [
      {
        title: 'Wait for green, then tap',
        image: svg(
          `<rect x="60" y="70" width="240" height="180" rx="22" fill="#1a2429"/>` + text(180, 168, 'wait …', DIM, 30, 800) +
            arrow(320, 360, 160, '#ffffff') +
            `<rect x="380" y="70" width="240" height="180" rx="22" fill="#1fbf8f"/>` + text(500, 172, 'TAP!', '#062a24', 48, 900),
        ),
        alt: 'A dark pad that says wait, then a green pad that says TAP.',
        lines: [
          'The pad stays dark for a random moment. When it turns green, tap it or press Space as fast as you can.',
          'Your reaction is the time from green to your tap.',
        ],
      },
      {
        title: 'Too early or too late costs a second',
        image: svg(
          `<rect x="60" y="80" width="230" height="150" rx="20" fill="#5a1f1f"/>` + text(175, 150, 'Too early', '#ffffff', 28) + text(175, 190, '1,000 ms', '#ffb4a8', 22, 700) +
            `<rect x="350" y="80" width="230" height="150" rx="20" fill="#5a1f1f"/>` + text(465, 150, 'Missed', '#ffffff', 28) + text(465, 190, '1,000 ms', '#ffb4a8', 22, 700) +
            text(320, 280, 'no transaction is sent', DIM, 18, 600),
        ),
        alt: 'Too early and missed each count 1,000 milliseconds; no transaction is sent.',
        lines: [
          'A tap before green, or less than 0.1 seconds after it (a guess, not a reaction), counts as a false start.',
          'No tap within one second is a miss. Both count 1,000 ms and send nothing.',
        ],
      },
      {
        title: 'Your tap against Kaspa',
        image: svg(
          blocks(120, 11, GREY, 40) + `<rect x="144" y="120" width="38" height="16" rx="4" fill="${YELLOW}"/><rect x="196" y="120" width="38" height="16" rx="4" fill="${YELLOW}"/><rect x="456" y="120" width="38" height="16" rx="4" fill="${GREEN}"/>` +
            text(190, 90, 'you: 243 ms', YELLOW, 20, 700) + text(475, 90, 'Kaspa: 0.7 s', GREEN, 20, 700) +
            text(320, 210, 'yellow: blocks made while you reacted', '#ffffff', 18, 600) + text(320, 245, 'teal: the block with your tap', '#ffffff', 18, 600),
        ),
        alt: 'A band of blocks: yellow ones were made while you reacted, a teal one holds your tap.',
        lines: [
          'Every valid tap is a real Kaspa transaction with your reaction in it.',
          'After each try you see how many blocks Kaspa made while you reacted (yellow), and how long Kaspa needed to put your tap into a block (teal).',
        ],
      },
      {
        title: 'Ten tries, lowest average wins',
        image: svg(
          Array.from({ length: 10 }, (_, i) => `<rect x="${40 + i * 58}" y="120" width="48" height="44" rx="10" fill="${i === 3 ? '#5a1f1f' : GREEN}"/>` + text(64 + i * 58, 149, i === 3 ? '×' : String([244, 267, 231, 0, 252, 228, 260, 239, 248, 236][i]), i === 3 ? '#ffffff' : '#062a24', 15, 800)).join('') +
            text(320, 230, 'average · lower is better', '#ffffff', 22, 800),
        ),
        alt: 'Ten tries with reaction times; the average counts, lower is better.',
        lines: [
          'A round has ten tries. Your score is the average over all ten, lower is better.',
          'After each try the result stays up for a moment; tap the pad to go on sooner. Ready?',
        ],
      },
    ],
  },

  blockhunt: {
    title: 'Block Hunt',
    start: roundStart('blockhunt'),
    summary: { image: gameGuides.blockhunt.image, alt: gameGuides.blockhunt.alt, rules: [gameGuides.blockhunt.controls, gameGuides.blockhunt.scoring] },
    steps: [
      {
        title: 'Every square is a Kaspa block',
        image: svg(
          [[560, 90, '7c2e'], [470, 170, 'a3f9'], [380, 110, 'e41b'], [290, 200, '19d0'], [200, 130, 'c87a'], [110, 190, '5f02']].map(([x, y, h]) => block(x as number, y as number, GREY, h as string)).join('') +
            `<path d="M600 270H60" stroke="${DIM}" stroke-width="3" stroke-dasharray="8 8"/><path d="M60 270l16-10v20z" fill="${DIM}"/>` +
            text(320, 304, 'about 10 new blocks per second', DIM, 18, 600),
        ),
        alt: 'Grey squares with short hashes fly from right to left.',
        lines: [
          'Kaspa makes about ten blocks per second. Each one flies across the field as a square, from right to left.',
          'The characters on a square are the start of its block hash. These are real blocks from the network, shown the moment they arrive.',
        ],
      },
      {
        title: 'Hit a block: one transaction',
        image: svg(
          block(250, 150, GREY, 'a3f9') + crosshair(250, 150, 40) + text(250, 62, '+1') +
            arrow(320, 452, 150, GREEN) + text(520, 140, 'in a block', GREEN, 20, 700) + text(520, 168, 'after 0.6 s ✓', GREEN, 20, 700),
        ),
        alt: 'A crosshair on a grey block, +1, then: in a block after 0.6 seconds.',
        lines: [
          `Tap or click a block. Your shot is a real Kaspa transaction. A grey block is worth ${HUNT_POINTS.block} point.`,
          'The hit shows at once. The point counts when Kaspa puts your shot into a block, usually in less than a second.',
        ],
      },
      {
        title: 'Green: your hit came back',
        image: svg(
          `<circle cx="150" cy="200" r="7" fill="#fff"/>` + text(150, 240, 'your hit', '#ffffff', 16, 600) +
            `<path d="M165 192C260 140 360 120 440 140" stroke="${GREEN}" stroke-width="3" fill="none" stroke-dasharray="6 6"/>` +
            glow('g', 4) + `<g filter="url(#g)">${block(480, 150, GREEN, '2ca8', 60)}</g>` +
            text(480, 100, 'your hit', GREEN, 18, 700) + text(480, 230, `+${HUNT_POINTS.own}`),
        ),
        alt: 'A dotted line from your hit to a green block marked your hit, worth 3 points.',
        lines: [
          'The block that carries your hit flies by in green, marked "your hit". That is your transaction, now part of Kaspa.',
          `Hit the green block for ${HUNT_POINTS.own} points. Misses do not come back, only hits.`,
        ],
      },
      {
        title: 'Gold: a lucky block',
        image: svg(
          block(170, 170, GREY, 'a3f9') + block(470, 170, GREY, '7c2e') + glow('glow', 8) +
            `<g filter="url(#glow)">${block(320, 150, GOLD, '00c4', 46)}</g>` +
            text(320, 90, `+${HUNT_POINTS.golden}`, GOLD, 30) + text(320, 250, 'hash starts with 00', GOLD, 18, 700),
        ),
        alt: 'A glowing golden block with the hash 00c4 between two grey blocks, worth 10 points.',
        lines: [
          `About one block in 256 has a hash that starts with 00. It glows gold, is smaller and faster, and is worth ${HUNT_POINTS.golden} points.`,
          'At ten blocks per second that is one about every 25 seconds. A round lasts 30 seconds. Ready?',
        ],
      },
    ],
  },
};

const PUBLIC_NOTE = '<p class="note">Your nickname appears with your score on the public leaderboard.</p>';

/**
 * The guide dialog of a game. `step` 0 and up shows that step of the intro; -1 (or past the end) shows
 * the short summary for players who have seen the intro, with a way back into it.
 */
export function gameIntro(game: IntroGame, step: number, publicScores = false): string {
  const intro = INTROS[game];
  if (step < 0 || step >= intro.steps.length) {
    return `
    <h2 id="round-guide-title">${intro.title}</h2>
    <img class="round-guide-image" src="${intro.summary.image}" alt="${intro.summary.alt}">
    <ul class="round-guide-rules">${intro.summary.rules.map((rule) => `<li>${rule}</li>`).join('')}</ul>
    ${publicScores ? PUBLIC_NOTE : ''}
    <form method="dialog" class="row">
      <button class="btn ghost" type="submit">Back</button>
      <button class="btn ghost" type="button" data-action="intro" data-game="${game}" data-step="0">How it works</button>
      <button class="btn primary" type="button" ${intro.start}>Start round</button>
    </form>`;
  }
  const s = intro.steps[step]!;
  const total = intro.steps.length;
  const last = step === total - 1;
  const dots = intro.steps.map((_, i) => `<i${i === step ? ' class="on"' : ''}></i>`).join('');
  return `
    <p class="intro-step"><span class="intro-dots" aria-hidden="true">${dots}</span>${intro.title} · step ${step + 1} of ${total}</p>
    <h2 id="round-guide-title">${s.title}</h2>
    <img class="round-guide-image" src="${s.image}" alt="${s.alt}">
    ${s.lines.map((line) => `<p class="intro-text">${line}</p>`).join('')}
    ${last && publicScores ? PUBLIC_NOTE : ''}
    <form method="dialog" class="row intro-nav">
      ${step > 0 ? `<button class="btn ghost" type="button" data-action="intro" data-game="${game}" data-step="${step - 1}">Back</button>` : '<button class="btn ghost" type="submit">Close</button>'}
      ${last ? '' : `<button class="btn ghost" type="button" ${intro.start}>Skip</button>`}
      ${last
        ? `<button class="btn primary" type="button" ${intro.start}>Start round</button>`
        : `<button class="btn primary" type="button" data-action="intro" data-game="${game}" data-step="${step + 1}">Next</button>`}
    </form>`;
}
