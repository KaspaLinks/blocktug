import type { RoundMode } from '../game/game';
// Serve the previews with the app so they require no separate authenticated requests.
import galleryImage from './images/gallery-guide.jpg?inline';
import tugImage from './images/tug-guide.jpg?inline';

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
} satisfies Record<RoundMode, { title: string; image: string; alt: string; controls: string; scoring: string }>;

export function roundGuide(mode: RoundMode, publicScores = false): string {
  const guide = gameGuides[mode];
  return `
    <h2 id="round-guide-title">${guide.title}</h2>
    <img class="round-guide-image" src="${guide.image}" alt="${guide.alt}">
    <ul class="round-guide-rules">
      <li>${guide.controls}</li>
      <li>${guide.scoring}</li>
    </ul>
    ${publicScores ? '<p class="note">Your nickname appears with your score on the public leaderboard.</p>' : ''}
    <form method="dialog" class="row">
      <button class="btn ghost" type="submit">Back</button>
      <button class="btn primary" type="button" data-action="round" data-mode="${mode}">Start round</button>
    </form>`;
}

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

export function reflexGuide(publicScores = false): string {
  return `
    <h2 id="round-guide-title">Reflex</h2>
    <img class="round-guide-image" src="${REFLEX_IMAGE}" alt="A green pad that says TAP.">
    <ul class="round-guide-rules">
      <li>Ten tries. When the pad turns green, tap it or press Space as fast as you can. Too early or too late counts one second.</li>
      <li>Every valid tap is a real Kaspa transaction. You see your reaction next to the time Kaspa needed to put that tap into a block.</li>
    </ul>
    ${publicScores ? '<p class="note">Your nickname appears with your average on the public leaderboard.</p>' : ''}
    <form method="dialog" class="row">
      <button class="btn ghost" type="submit">Back</button>
      <button class="btn primary" type="button" data-action="reflex-start">Start round</button>
    </form>`;
}
