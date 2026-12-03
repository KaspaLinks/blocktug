import type { RoundMode } from '../game/game';
// Serve the previews with the app so they require no separate authenticated requests.
import galleryImage from './images/gallery-guide.jpg?inline';
import tugImage from './images/tug-guide.jpg?inline';

/** Block Hunt (ADR 0042) has no screenshot yet: a drawing of blocks flying by stands in for it. */
export const BLOCKHUNT_IMAGE =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 320"><rect width="640" height="320" fill="#0b1215"/>` +
      `<g fill="none" stroke="#49eacb" stroke-opacity=".12">${Array.from({ length: 9 }, (_, i) => `<path d="M${i * 80} 0V320"/>`).join('')}</g>` +
      [
        [520, 70, '#5b6b70', '7c2e'], [430, 150, '#5b6b70', 'a3f9'], [300, 95, '#49eacb', 'e41b'], [210, 200, '#5b6b70', '19d0'],
        [110, 120, '#5b6b70', 'c87a'], [360, 230, '#5b6b70', '5f02'], [585, 205, '#5b6b70', 'b1e4'],
      ]
        .map(([x, y, c, h]) => `<g transform="translate(${x} ${y})"><rect x="-26" y="-26" width="52" height="52" rx="8" fill="${c}"/><text y="6" text-anchor="middle" font-family="ui-monospace,monospace" font-size="15" fill="#0b1215">${h}</text></g>`)
        .join('') +
      `<g transform="translate(250 60)"><rect x="-22" y="-22" width="44" height="44" rx="8" fill="#f2b632"/><text y="6" text-anchor="middle" font-family="ui-monospace,monospace" font-size="14" fill="#0b1215">00c4</text></g>` +
      `<circle cx="210" cy="200" r="34" fill="none" stroke="#fff" stroke-width="3"/><path d="M210 158v18M210 224v18M168 200h18M234 200h18" stroke="#fff" stroke-width="3"/></svg>`,
  );

export const gameGuides = {
  gallery: {
    title: 'Shooting Gallery',
    image: galleryImage,
    alt: 'Three rows of moving targets. The smallest targets are in the top row.',
    controls: 'Tap or click a target. Aim for the center. The top row gives triple points.',
    scoring: 'Your points count when Kaspa includes the shot in a block.',
  },
  sprint: {
    title: 'Tug of War',
    image: tugImage,
    alt: 'The teal team pulls against a gray team, with a flag at the center of the rope.',
    controls: 'Tap Pull or press Space repeatedly. Beat your best or the starting score.',
    scoring: 'Watch the rope move as Kaspa includes your pulls in blocks.',
  },
  blockhunt: {
    title: 'Block Hunt',
    image: BLOCKHUNT_IMAGE,
    alt: 'Kaspa blocks fly across the field as squares with part of their hash; a golden one starts with 00.',
    controls: 'Every Kaspa block flies by as a target, about ten per second. Tap or click them. A block 1 point, a golden block (hash starts with 00) 10, a block that carries one of your hits 3.',
    scoring: 'Every tap is a transaction. Your points count when Kaspa includes the shot in a block. A block that took one of your hits then flies by as your own target.',
  },
} satisfies Record<RoundMode, { title: string; image: string; alt: string; controls: string; scoring: string }>;

export function countdownNumber(seconds: number): string {
  return String(Math.max(1, Math.ceil(seconds)));
}

export function roundCountdown(seconds: number): string {
  return `<div class="round-countdown" role="status" aria-atomic="true">
    <div><span>Starts in</span><strong data-r="countdown">${countdownNumber(seconds)}</strong></div>
  </div>`;
}

/** Reflex (ADR 0041) has no screenshot yet: a small drawing of the pad stands in for it. */
export const REFLEX_IMAGE =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 320"><rect width="640" height="320" fill="#0b1215"/>` +
      `<rect x="150" y="40" width="340" height="240" rx="28" fill="#1fbf8f"/>` +
      `<text x="320" y="150" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="900" font-size="72" fill="#062a24">TAP!</text>` +
      `<text x="320" y="215" text-anchor="middle" font-family="system-ui,sans-serif" font-weight="700" font-size="30" fill="#062a24">243 ms · 2 blocks</text>` +
      `<g fill="#49eacb" opacity=".55">${Array.from({ length: 10 }, (_, i) => `<rect x="${40 + i * 58}" y="292" width="40" height="12" rx="3"/>`).join('')}</g></svg>`,
  );

export const reflexGuideText = {
  title: 'Reflex',
  text: 'Wait for green, then tap. Your reaction against Kaspa.',
};
