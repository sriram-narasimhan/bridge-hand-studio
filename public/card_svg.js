// Crisp procedural SVG playing card image generator (zero external assets, Retina-sharp, 2-color & 4-color aware)

import { SUIT_SYMBOLS } from './bridge_core.js';

const svgUriCache = new Map();

const SUIT_COLORS_4 = {
  S: '#181c20',
  H: '#c81e1e',
  D: '#1558c0',
  C: '#167a3e',
};

const SUIT_COLORS_2 = {
  S: '#181c20',
  H: '#c81e1e',
  D: '#c81e1e',
  C: '#181c20',
};

const SUIT_BG_TINT_4 = {
  S: '#f4f5f6',
  H: '#fdf2f2',
  D: '#f0f5fd',
  C: '#eff8f2',
};

const SUIT_BG_TINT_2 = {
  S: '#f4f5f6',
  H: '#fdf2f2',
  D: '#fdf2f2',
  C: '#f4f5f6',
};

function buildCardSvg(suit, rank, fourColor) {
  const palette = fourColor ? SUIT_COLORS_4 : SUIT_COLORS_2;
  const tintMap = fourColor ? SUIT_BG_TINT_4 : SUIT_BG_TINT_2;
  const color = palette[suit] || '#181c20';
  const tint = tintMap[suit] || '#f6f6f6';
  const sym = SUIT_SYMBOLS[suit] || '';
  const label = rank === 'T' ? '10' : rank;
  const isTen = rank === 'T';
  const isAce = rank === 'A';

  const cornerRankSize = isTen ? 16 : 19;
  const cornerRankX = isTen ? 7 : 9;

  const centerArt = isAce
    ? `
      <circle cx="36" cy="51" r="17" fill="${tint}" stroke="${color}" stroke-opacity="0.22" stroke-width="1.2"/>
      <text x="36" y="61" text-anchor="middle" font-family="Georgia, serif" font-size="33" fill="${color}">${sym}</text>
    `
    : `
      <text x="36" y="62" text-anchor="middle" font-family="Georgia, serif" font-size="30" fill="${color}" fill-opacity="0.9">${sym}</text>
    `;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 72 100" width="72" height="100">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#ffffff"/>
        <stop offset="100%" stop-color="#faf8f3"/>
      </linearGradient>
    </defs>
    <rect x="1" y="1" width="70" height="98" rx="7" fill="url(#g)" stroke="#c7bfb0" stroke-width="1.6"/>
    <text x="${cornerRankX}" y="21" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="${cornerRankSize}" font-weight="800" letter-spacing="${isTen ? '-1.2' : '0'}" fill="${color}">${label}</text>
    <text x="14" y="37" text-anchor="middle" font-family="Georgia, serif" font-size="16" fill="${color}">${sym}</text>
    ${centerArt}
    <g transform="rotate(180 36 50)">
      <text x="${cornerRankX}" y="21" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="${cornerRankSize}" font-weight="800" letter-spacing="${isTen ? '-1.2' : '0'}" fill="${color}">${label}</text>
      <text x="14" y="37" text-anchor="middle" font-family="Georgia, serif" font-size="16" fill="${color}">${sym}</text>
    </g>
  </svg>`;
}

export function getCardImageUri(card, fourColor = true) {
  if (!card || card.length < 2) return '';
  const suit = card[0];
  const rank = card[1];
  const key = `${suit}${rank}|${fourColor ? '4' : '2'}`;
  let uri = svgUriCache.get(key);
  if (!uri) {
    const svg = buildCardSvg(suit, rank, fourColor);
    uri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    svgUriCache.set(key, uri);
  }
  return uri;
}
