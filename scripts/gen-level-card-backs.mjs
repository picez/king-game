// ---------------------------------------------------------------------------
// Level-reward card backs (Stage 46.1). Six original designs, drawn as SVG here and
// rasterised by headless Chrome to the SAME 750×1050 full-bleed format as the four
// stock backs (public/cards/back/back-{green,red,blue,dark}); the WebP twin is made
// with the system ffmpeg (libwebp), like scripts/optimize-webp.mjs. No npm deps.
//
//   node scripts/gen-level-card-backs.mjs            (all six)
//   node scripts/gen-level-card-backs.mjs peacock    (just one)
//
// Chrome: $CHROME_PATH, else the default Windows install path. Everything random is a
// seeded PRNG, so a re-run draws the very same stars / feathers.
// Ids must match the `cardBack` rewards in src/progress/levels.ts.
// ---------------------------------------------------------------------------

import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, existsSync, statSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'public', 'cards', 'back');
const W = 750, H = 1050, CX = W / 2, CY = H / 2;
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';

// ── helpers ─────────────────────────────────────────────────────────────────
function rng(seed) { // mulberry32
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const f = (n) => Math.round(n * 100) / 100;

const GOLD_DEFS = `
  <linearGradient id="gold" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#8a6a1c"/><stop offset="0.22" stop-color="#f6df92"/>
    <stop offset="0.45" stop-color="#c99a2e"/><stop offset="0.7" stop-color="#fff0b8"/>
    <stop offset="1" stop-color="#9c7320"/>
  </linearGradient>
  <linearGradient id="goldV" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#fff0b8"/><stop offset="0.5" stop-color="#d4a73a"/>
    <stop offset="1" stop-color="#8a6a1c"/>
  </linearGradient>
  <linearGradient id="silver" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#8d97ad"/><stop offset="0.3" stop-color="#f4f6fb"/>
    <stop offset="0.6" stop-color="#aab3c6"/><stop offset="1" stop-color="#e6eaf3"/>
  </linearGradient>
  <clipPath id="inner"><rect x="58" y="58" width="${W - 116}" height="${H - 116}" rx="10"/></clipPath>`;

/** The double frame every stock back has: a thick metallic band + a hairline inside. */
function frame(paint = 'url(#gold)', beads = false) {
  let s = `<rect x="34" y="34" width="${W - 68}" height="${H - 68}" rx="16" fill="none" stroke="${paint}" stroke-width="12"/>
  <rect x="58" y="58" width="${W - 116}" height="${H - 116}" rx="10" fill="none" stroke="${paint}" stroke-width="2.5"/>`;
  if (beads) {
    for (let x = 80; x <= W - 80; x += 22) s += `<circle cx="${x}" cy="47" r="2.2" fill="#fff3c4" opacity="0.8"/><circle cx="${x}" cy="${H - 47}" r="2.2" fill="#fff3c4" opacity="0.8"/>`;
  }
  return s;
}

/** A logarithmic-spiral scroll as a path (used for filigree corners). */
function spiral(cx, cy, r0, turns, dir = 1, rot = 0) {
  const pts = [];
  const n = Math.round(turns * 40);
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * turns * Math.PI * 2;
    const r = r0 * Math.exp(-0.28 * t);
    const a = rot + dir * t;
    pts.push(`${f(cx + r * Math.cos(a))},${f(cy + r * Math.sin(a))}`);
  }
  return `M${pts.join(' L')}`;
}

// suit outlines centred on (0,0), ~60px tall
const SUIT = {
  heart: 'M0,26 C-34,2 -38,-22 -20,-30 C-9,-35 0,-26 0,-18 C0,-26 9,-35 20,-30 C38,-22 34,2 0,26Z',
  diamond: 'M0,-32 L24,0 L0,32 L-24,0Z',
  spade: 'M0,-30 C-34,-6 -38,14 -20,22 C-10,26 -3,20 -2,14 L-8,32 L8,32 L2,14 C3,20 10,26 20,22 C38,14 34,-6 0,-30Z',
  club: 'M0,-31 a12,12 0 1,1 -0.1,0Z M-15,-4 a12,12 0 1,1 -0.1,0Z M15,-4 a12,12 0 1,1 -0.1,0Z M-3,6 L-8,32 L8,32 L3,6Z',
};

// ── 1. starry night ─────────────────────────────────────────────────────────
function starry() {
  const r = rng(4);
  let stars = '';
  for (let i = 0; i < 260; i++) {
    const x = 64 + r() * (W - 128), y = 64 + r() * (H - 128);
    const rad = 0.5 + Math.pow(r(), 3) * 2.4;
    const warm = r() < 0.25;
    stars += `<circle cx="${f(x)}" cy="${f(y)}" r="${f(rad)}" fill="${warm ? '#ffe7a8' : '#ffffff'}" opacity="${f(0.35 + r() * 0.65)}"/>`;
  }
  const sparkle = (x, y, s) => `<path transform="translate(${f(x)} ${f(y)}) scale(${f(s)})" d="M0,-10 C1,-2 2,-1 10,0 C2,1 1,2 0,10 C-1,2 -2,1 -10,0 C-2,-1 -1,-2 0,-10Z" fill="#fff6d6"/>`;
  let sparks = '';
  for (let i = 0; i < 16; i++) sparks += sparkle(80 + r() * (W - 160), 80 + r() * (H - 160), 0.6 + r() * 1.1);
  // a small constellation in each corner region
  const cons = [[[120, 140], [170, 118], [228, 150], [262, 128]], [[520, 880], [566, 912], [612, 890], [640, 930], [600, 962]]];
  let lines = '';
  for (const c of cons) {
    lines += `<polyline points="${c.map((p) => p.join(',')).join(' ')}" fill="none" stroke="#cfd9ff" stroke-width="1" opacity="0.45"/>`;
    lines += c.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.6" fill="#ffffff"/>`).join('');
  }
  return `
  <defs>${GOLD_DEFS}
    <radialGradient id="sky" cx="0.5" cy="0.46" r="0.75">
      <stop offset="0" stop-color="#2b3b7c"/><stop offset="0.5" stop-color="#151f52"/><stop offset="1" stop-color="#070a1f"/>
    </radialGradient>
    <filter id="haze" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="38"/></filter>
    <filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="10"/></filter>
    <mask id="moon"><rect width="${W}" height="${H}" fill="#000"/><circle cx="${CX}" cy="${CY}" r="92" fill="#fff"/><circle cx="${CX + 40}" cy="${CY - 26}" r="80" fill="#000"/></mask>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#sky)"/>
  <g clip-path="url(#inner)">
    <ellipse cx="${CX}" cy="${CY}" rx="520" ry="110" transform="rotate(-56 ${CX} ${CY})" fill="#8ea6ff" opacity="0.16" filter="url(#haze)"/>
    ${stars}${sparks}${lines}
  </g>
  <circle cx="${CX}" cy="${CY}" r="186" fill="#0a1030" opacity="0.55"/>
  <circle cx="${CX}" cy="${CY}" r="186" fill="none" stroke="url(#gold)" stroke-width="4"/>
  <circle cx="${CX}" cy="${CY}" r="168" fill="none" stroke="url(#gold)" stroke-width="1.2" stroke-dasharray="2 7"/>
  <circle cx="${CX}" cy="${CY}" r="150" fill="none" stroke="url(#gold)" stroke-width="1.5"/>
  <circle cx="${CX - 10}" cy="${CY + 6}" r="96" fill="#ffe7a0" opacity="0.35" filter="url(#glow)" mask="url(#moon)"/>
  <rect width="${W}" height="${H}" fill="url(#gold)" mask="url(#moon)"/>
  ${sparkle(CX + 58, CY + 34, 1.6)}${sparkle(CX + 86, CY - 62, 0.9)}${sparkle(CX + 30, CY + 92, 0.7)}
  ${[0, 90, 180, 270].map((a) => `<path transform="rotate(${a} ${CX} ${CY})" d="M${CX},${CY - 186} l7,-16 l-7,-16 l-7,16Z" fill="url(#gold)"/>`).join('')}
  ${frame('url(#gold)')}`;
}

// ── 2. damask ───────────────────────────────────────────────────────────────
/** One symmetric damask ornament, ~120×150, centred on (0,0). */
function damaskMotif() {
  const half = `
    <path d="M4,-58 C30,-50 44,-28 34,-8 C28,4 14,2 16,-8 C18,-16 28,-14 26,-8" fill="none" stroke-width="5" stroke-linecap="round"/>
    <path d="M6,8 C38,6 58,24 52,46 C48,60 32,58 32,48 C32,40 42,40 42,46" fill="none" stroke-width="5" stroke-linecap="round"/>
    <path d="M4,30 C22,40 26,60 8,74" fill="none" stroke-width="4" stroke-linecap="round"/>
    <path d="M30,-34 C50,-40 60,-30 58,-18 C52,-24 42,-26 30,-34Z"/>
    <path d="M40,16 C60,10 70,0 66,-12 C58,-2 50,6 40,16Z"/>`;
  return `
    <path d="M0,-70 C16,-52 20,-30 0,-6 C-20,-30 -16,-52 0,-70Z"/>
    <path d="M0,0 C12,14 12,34 0,54 C-12,34 -12,14 0,0Z"/>
    <path d="M0,58 l8,10 l-8,10 l-8,-10Z"/>
    <circle cx="0" cy="-80" r="5"/>
    <g>${half}</g><g transform="scale(-1 1)">${half}</g>`;
}
function damask() {
  const m = damaskMotif();
  return `
  <defs>${GOLD_DEFS}
    <radialGradient id="wine" cx="0.5" cy="0.45" r="0.8">
      <stop offset="0" stop-color="#7a1a2c"/><stop offset="0.6" stop-color="#561021"/><stop offset="1" stop-color="#2e0712"/>
    </radialGradient>
    <pattern id="dmk" width="150" height="180" patternUnits="userSpaceOnUse" x="0" y="15">
      <g transform="translate(75 90) scale(0.62)" fill="#9b2c43" stroke="#9b2c43" opacity="0.55">${m}</g>
      <g transform="translate(0 0) scale(0.62)" fill="#9b2c43" stroke="#9b2c43" opacity="0.55">${m}</g>
      <g transform="translate(150 0) scale(0.62)" fill="#9b2c43" stroke="#9b2c43" opacity="0.55">${m}</g>
      <g transform="translate(0 180) scale(0.62)" fill="#9b2c43" stroke="#9b2c43" opacity="0.55">${m}</g>
      <g transform="translate(150 180) scale(0.62)" fill="#9b2c43" stroke="#9b2c43" opacity="0.55">${m}</g>
    </pattern>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#wine)"/>
  <rect x="58" y="58" width="${W - 116}" height="${H - 116}" fill="url(#dmk)"/>
  <ellipse cx="${CX}" cy="${CY}" rx="198" ry="282" fill="#3d0a17"/>
  <ellipse cx="${CX}" cy="${CY}" rx="198" ry="282" fill="none" stroke="url(#gold)" stroke-width="7"/>
  <ellipse cx="${CX}" cy="${CY}" rx="180" ry="264" fill="none" stroke="url(#gold)" stroke-width="1.6"/>
  <ellipse cx="${CX}" cy="${CY}" rx="170" ry="254" fill="none" stroke="#c99a2e" stroke-width="1" stroke-dasharray="1 6" opacity="0.8"/>
  <g transform="translate(${CX} ${CY + 6}) scale(2.05)" fill="url(#gold)" stroke="url(#gold)">${m}</g>
  ${[[CX, CY - 282], [CX, CY + 282], [CX - 198, CY], [CX + 198, CY]].map(([x, y]) => `<path d="M${x},${y - 12} l10,12 l-10,12 l-10,-12Z" fill="url(#gold)"/>`).join('')}
  ${frame('url(#gold)')}`;
}

// ── 3. gilded filigree ──────────────────────────────────────────────────────
function gilded() {
  let guilloche = '';
  for (let a = 0; a < 180; a += 7.5) guilloche += `<ellipse cx="${CX}" cy="${CY}" rx="250" ry="96" transform="rotate(${a} ${CX} ${CY})" fill="none" stroke="#d9b45a" stroke-width="0.9" opacity="0.32"/>`;
  let petals = '';
  for (let a = 0; a < 360; a += 15) petals += `<ellipse cx="${CX}" cy="${CY - 74}" rx="15" ry="58" transform="rotate(${a} ${CX} ${CY})" fill="url(#goldV)" stroke="#3a2708" stroke-width="1.5"/>`;
  let petals2 = '';
  for (let a = 7.5; a < 360; a += 15) petals2 += `<ellipse cx="${CX}" cy="${CY - 44}" rx="9" ry="30" transform="rotate(${a} ${CX} ${CY})" fill="#f6df92" stroke="#3a2708" stroke-width="1.2"/>`;
  const corner = (x, y, sx, sy) => `<g transform="translate(${x} ${y}) scale(${sx} ${sy})" fill="none" stroke="url(#gold)" stroke-linecap="round">
      <path d="M0,0 C40,4 70,20 84,52" stroke-width="4"/>
      <path d="M0,0 C4,40 20,70 52,84" stroke-width="4"/>
      <path d="${spiral(96, 60, 26, 1.6, -1, Math.PI)}" stroke-width="3"/>
      <path d="${spiral(60, 96, 26, 1.6, 1, -Math.PI / 2)}" stroke-width="3"/>
      <path d="M14,14 C40,30 46,46 44,64" stroke-width="2"/>
      <circle cx="24" cy="24" r="7" fill="url(#gold)" stroke="none"/>
      <path d="M44,44 l10,-4 l-4,10Z" fill="url(#gold)" stroke="none"/>
    </g>`;
  const scrollPair = (y, flip) => `<g transform="translate(${CX} ${y}) scale(1 ${flip})" fill="none" stroke="url(#gold)" stroke-width="3" stroke-linecap="round">
      <path d="M-150,0 C-90,-6 -40,-30 0,-40 C40,-30 90,-6 150,0"/>
      <path d="${spiral(-150, -22, 22, 1.4, -1, Math.PI / 2)}"/>
      <path d="${spiral(150, -22, 22, 1.4, 1, Math.PI / 2)}"/>
      <path d="M0,-40 l12,-16 l-12,-16 l-12,16Z" fill="url(#gold)" stroke="none"/>
    </g>`;
  return `
  <defs>${GOLD_DEFS}
    <radialGradient id="noir" cx="0.5" cy="0.5" r="0.75">
      <stop offset="0" stop-color="#3a2810"/><stop offset="0.55" stop-color="#1f1508"/><stop offset="1" stop-color="#0c0803"/>
    </radialGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#noir)"/>
  <g clip-path="url(#inner)">${guilloche}</g>
  <circle cx="${CX}" cy="${CY}" r="150" fill="#1a1207" stroke="url(#gold)" stroke-width="3"/>
  ${petals}${petals2}
  <circle cx="${CX}" cy="${CY}" r="22" fill="url(#gold)" stroke="#3a2708" stroke-width="2"/>
  <circle cx="${CX}" cy="${CY}" r="9" fill="#1a1207"/>
  <circle cx="${CX}" cy="${CY}" r="164" fill="none" stroke="url(#gold)" stroke-width="1.2" stroke-dasharray="3 6"/>
  ${scrollPair(CY - 230, 1)}${scrollPair(CY + 230, -1)}
  ${corner(70, 70, 1, 1)}${corner(W - 70, 70, -1, 1)}${corner(70, H - 70, 1, -1)}${corner(W - 70, H - 70, -1, -1)}
  ${frame('url(#gold)', true)}`;
}

// ── 4. peacock feathers ─────────────────────────────────────────────────────
function eye(x, y, s, barbs = true) {
  let b = '';
  if (barbs) for (let i = -9; i <= 9; i++) {
    const a = (i / 9) * 1.15;
    b += `<path d="M0,64 Q${f(Math.sin(a) * 30)},20 ${f(Math.sin(a) * 52)},${f(-Math.cos(a) * 58)}" stroke="#3fb58a" stroke-width="1.2" fill="none" opacity="0.55"/>`;
  }
  return `<g transform="translate(${f(x)} ${f(y)}) scale(${f(s)})">${b}
    <ellipse cx="0" cy="0" rx="36" ry="46" fill="#1e7a5a" opacity="0.9"/>
    <ellipse cx="0" cy="2" rx="28" ry="36" fill="#d4ac3e"/>
    <ellipse cx="0" cy="4" rx="22" ry="28" fill="#17a39a"/>
    <ellipse cx="0" cy="7" rx="14" ry="18" fill="#123b8c"/>
    <ellipse cx="0" cy="9" rx="7" ry="9.5" fill="#06143a"/>
    <ellipse cx="-3" cy="3" rx="2.5" ry="3.5" fill="#bfe9ff" opacity="0.7"/>
  </g>`;
}
function peacock() {
  let field = '';
  const r = rng(23);
  for (let row = 0; row < 12; row++) {
    const y = 40 + row * 92;
    const off = row % 2 ? 60 : 0;
    for (let col = -1; col < 8; col++) field += eye(col * 120 + off + (r() - 0.5) * 6, y, 0.92 + r() * 0.08);
  }
  return `
  <defs>${GOLD_DEFS}
    <linearGradient id="deep" x1="0" y1="0" x2="0.4" y2="1">
      <stop offset="0" stop-color="#05424a"/><stop offset="0.55" stop-color="#062c45"/><stop offset="1" stop-color="#081a3d"/>
    </linearGradient>
    <radialGradient id="vign" cx="0.5" cy="0.5" r="0.7">
      <stop offset="0.5" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.55"/>
    </radialGradient>
    <linearGradient id="emeraldGold" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#9c7a22"/><stop offset="0.3" stop-color="#f2dc8c"/><stop offset="0.6" stop-color="#3fbf8f"/><stop offset="1" stop-color="#d4ac3e"/>
    </linearGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#deep)"/>
  <g clip-path="url(#inner)" opacity="0.5">${field}</g>
  <rect width="${W}" height="${H}" fill="url(#vign)"/>
  <ellipse cx="${CX}" cy="${CY}" rx="170" ry="230" fill="#041a2e"/>
  <ellipse cx="${CX}" cy="${CY}" rx="170" ry="230" fill="none" stroke="url(#emeraldGold)" stroke-width="6"/>
  <ellipse cx="${CX}" cy="${CY}" rx="154" ry="214" fill="none" stroke="url(#gold)" stroke-width="1.4"/>
  ${eye(CX, CY - 10, 2.55)}
  <path d="M${CX},${CY + 160} L${CX},${CY + 206}" stroke="url(#gold)" stroke-width="3"/>
  ${frame('url(#emeraldGold)')}`;
}

// ── 5. neon ─────────────────────────────────────────────────────────────────
function neon() {
  let grid = '';
  for (let x = 58; x <= W - 58; x += 34) grid += `<line x1="${x}" y1="58" x2="${x}" y2="${H - 58}" stroke="#2a1c5c" stroke-width="1"/>`;
  for (let y = 58; y <= H - 58; y += 34) grid += `<line x1="58" y1="${y}" x2="${W - 58}" y2="${y}" stroke="#2a1c5c" stroke-width="1"/>`;
  const glow = (inner, color, w = 4) => `<g fill="none" stroke="${color}" stroke-width="${w}" stroke-linejoin="round" filter="url(#neonGlow)">${inner}</g>`;
  const dia = (s) => `<path d="M${CX},${CY - s * 1.35} L${CX + s},${CY} L${CX},${CY + s * 1.35} L${CX - s},${CY}Z"/>`;
  const suits = [['spade', CX, CY - 92, '#29f0ff'], ['heart', CX + 70, CY, '#ff3df0'], ['club', CX, CY + 92, '#29f0ff'], ['diamond', CX - 70, CY, '#ff3df0']];
  return `
  <defs>${GOLD_DEFS}
    <radialGradient id="night" cx="0.5" cy="0.5" r="0.75">
      <stop offset="0" stop-color="#1a0f3d"/><stop offset="0.6" stop-color="#0c0820"/><stop offset="1" stop-color="#05040d"/>
    </radialGradient>
    <filter id="neonGlow" x="-30%" y="-30%" width="160%" height="160%">
      <feGaussianBlur in="SourceGraphic" stdDeviation="7" result="b1"/>
      <feGaussianBlur in="SourceGraphic" stdDeviation="2.5" result="b2"/>
      <feMerge><feMergeNode in="b1"/><feMergeNode in="b1"/><feMergeNode in="b2"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#night)"/>
  <g clip-path="url(#inner)" opacity="0.8">${grid}</g>
  ${glow(`<rect x="34" y="34" width="${W - 68}" height="${H - 68}" rx="26"/>`, '#ff3df0', 6)}
  ${glow(`<rect x="62" y="62" width="${W - 124}" height="${H - 124}" rx="16"/>`, '#29f0ff', 2.5)}
  ${glow(dia(230), '#ff3df0', 4)}
  ${glow(dia(196), '#29f0ff', 2.5)}
  ${glow(`<circle cx="${CX}" cy="${CY}" r="132"/>`, '#b07bff', 2)}
  ${suits.map(([k, x, y, c]) => glow(`<path transform="translate(${x} ${y}) scale(0.95)" d="${SUIT[k]}"/>`, c, 3.5)).join('')}
  ${[[110, 110], [W - 110, 110], [110, H - 110], [W - 110, H - 110]].map(([x, y], i) => glow(`<path transform="translate(${x} ${y}) scale(0.5)" d="${SUIT[['diamond', 'heart', 'spade', 'club'][i]]}"/>`, i % 2 ? '#ff3df0' : '#29f0ff', 4)).join('')}
  ${glow(`<line x1="${CX - 120}" y1="${CY - 330}" x2="${CX + 120}" y2="${CY - 330}"/><line x1="${CX - 120}" y1="${CY + 330}" x2="${CX + 120}" y2="${CY + 330}"/>`, '#29f0ff', 3)}`;
}

// ── 6. royal crest ──────────────────────────────────────────────────────────
function royal() {
  const leaf = (x, y, a, s = 1) => `<ellipse cx="0" cy="0" rx="${f(7 * s)}" ry="${f(17 * s)}" transform="translate(${f(x)} ${f(y)}) rotate(${f(a)})" fill="url(#gold)"/>`;
  const branch = (dir) => {
    let s = `<path d="M${CX + dir * 30},${CY + 230} C${CX + dir * 190},${CY + 190} ${CX + dir * 220},${CY - 20} ${CX + dir * 170},${CY - 150}" fill="none" stroke="url(#gold)" stroke-width="4"/>`;
    for (let i = 1; i <= 9; i++) {
      const t = i / 10;
      // point on the cubic
      const P = [[CX + dir * 30, CY + 230], [CX + dir * 190, CY + 190], [CX + dir * 220, CY - 20], [CX + dir * 170, CY - 150]];
      const u = 1 - t;
      const x = u ** 3 * P[0][0] + 3 * u * u * t * P[1][0] + 3 * u * t * t * P[2][0] + t ** 3 * P[3][0];
      const y = u ** 3 * P[0][1] + 3 * u * u * t * P[1][1] + 3 * u * t * t * P[2][1] + t ** 3 * P[3][1];
      const dx = 3 * u * u * (P[1][0] - P[0][0]) + 6 * u * t * (P[2][0] - P[1][0]) + 3 * t * t * (P[3][0] - P[2][0]);
      const dy = 3 * u * u * (P[1][1] - P[0][1]) + 6 * u * t * (P[2][1] - P[1][1]) + 3 * t * t * (P[3][1] - P[2][1]);
      const ang = Math.atan2(dy, dx) * 180 / Math.PI + 90;
      const sc = 1.15 - t * 0.35;
      s += leaf(x + Math.cos((ang - 90 + 60 * dir) * Math.PI / 180) * 16, y + Math.sin((ang - 90 + 60 * dir) * Math.PI / 180) * 16, ang + 50 * dir, sc);
      s += leaf(x + Math.cos((ang - 90 - 60 * dir) * Math.PI / 180) * 16, y + Math.sin((ang - 90 - 60 * dir) * Math.PI / 180) * 16, ang - 50 * dir, sc);
    }
    return s;
  };
  const shield = 'M-118,-140 H118 V0 C118,92 56,146 0,176 C-56,146 -118,92 -118,0Z';
  const sy = CY + 40;
  const crown = `<g transform="translate(${CX} ${sy - 196})">
      <path d="M-86,40 L-96,-28 L-52,6 L-26,-46 L0,-6 L26,-46 L52,6 L96,-28 L86,40Z" fill="url(#gold)" stroke="#4a3208" stroke-width="2"/>
      <rect x="-90" y="36" width="180" height="22" rx="4" fill="url(#gold)" stroke="#4a3208" stroke-width="2"/>
      ${[-96, -26, 26, 96].map((x) => `<circle cx="${x}" cy="${x === -96 || x === 96 ? -32 : -50}" r="8" fill="url(#gold)" stroke="#4a3208" stroke-width="1.5"/>`).join('')}
      <path d="M0,-74 l9,14 l-9,14 l-9,-14Z" fill="url(#gold)" stroke="#4a3208" stroke-width="1.5"/>
      <circle cx="0" cy="47" r="6.5" fill="#c0283e"/><circle cx="-50" cy="47" r="5" fill="#1f6fd1"/><circle cx="50" cy="47" r="5" fill="#1f6fd1"/>
      <circle cx="0" cy="12" r="7" fill="#c0283e" stroke="#4a3208" stroke-width="1.5"/>
    </g>`;
  return `
  <defs>${GOLD_DEFS}
    <radialGradient id="purple" cx="0.5" cy="0.45" r="0.8">
      <stop offset="0" stop-color="#4a2486"/><stop offset="0.55" stop-color="#2c1260"/><stop offset="1" stop-color="#14072e"/>
    </radialGradient>
    <linearGradient id="shieldFill" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#3a1a72"/><stop offset="1" stop-color="#1b0a3d"/>
    </linearGradient>
    <pattern id="lattice" width="54" height="54" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <path d="M0,0 H54 M0,0 V54" stroke="#d4ac3e" stroke-width="1" opacity="0.22"/>
      <circle cx="27" cy="27" r="2.6" fill="#e9c768" opacity="0.4"/>
    </pattern>
  </defs>
  <rect width="${W}" height="${H}" fill="url(#purple)"/>
  <rect x="58" y="58" width="${W - 116}" height="${H - 116}" fill="url(#lattice)"/>
  <ellipse cx="${CX}" cy="${CY}" rx="262" ry="380" fill="#160733" opacity="0.6"/>
  ${branch(-1)}${branch(1)}
  <g transform="translate(${CX} ${sy})">
    <path d="${shield}" fill="url(#shieldFill)" stroke="url(#gold)" stroke-width="7"/>
    <path d="${shield}" transform="scale(0.86)" fill="none" stroke="url(#gold)" stroke-width="1.8"/>
    <path d="M-104,34 L0,-40 L104,34" fill="none" stroke="url(#gold)" stroke-width="10" opacity="0.9"/>
    ${[[-58, -78], [58, -78], [0, 108]].map(([x, y]) => `<path transform="translate(${x} ${y}) scale(0.62)" d="M0,-30 L8,-9 L30,-9 L12,4 L19,26 L0,13 L-19,26 L-12,4 L-30,-9 L-8,-9Z" fill="url(#gold)"/>`).join('')}
  </g>
  ${crown}
  <path d="M${CX - 120},${sy + 228} C${CX - 60},${sy + 210} ${CX + 60},${sy + 210} ${CX + 120},${sy + 228} L${CX + 108},${sy + 252} C${CX + 50},${sy + 236} ${CX - 50},${sy + 236} ${CX - 108},${sy + 252}Z" fill="url(#gold)" stroke="#4a3208" stroke-width="1.5"/>
  ${frame('url(#gold)', true)}`;
}

const DESIGNS = { starry, damask, gilded, peacock, neon, royal };

// ── render ──────────────────────────────────────────────────────────────────
if (!existsSync(CHROME)) { console.error(`Chrome not found at ${CHROME} (set CHROME_PATH)`); process.exit(2); }
const want = process.argv.slice(2);
const ids = want.length ? want : Object.keys(DESIGNS);
const tmp = mkdtempSync(join(tmpdir(), 'cm-backs-'));
let ok = 0;
for (const id of ids) {
  const draw = DESIGNS[id];
  if (!draw) { console.error(`unknown design ${id}`); continue; }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${draw()}</svg>`;
  const html = join(tmp, `${id}.html`);
  writeFileSync(html, `<!doctype html><html><head><style>html,body{margin:0;padding:0;background:#000;overflow:hidden}svg{display:block}</style></head><body>${svg}</body></html>`);
  const shot = join(tmp, `${id}.png`);
  const png = join(OUT, `back-${id}.png`);
  const webp = join(OUT, `back-${id}.webp`);
  // Old-style headless writes the file and exits; it occasionally exits WITHOUT writing
  // when launched right after the previous one, so retry with a fresh profile.
  for (let attempt = 0; attempt < 4 && !existsSync(shot); attempt++) {
    if (attempt) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1500);
    spawnSync(CHROME, [
      '--headless', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
      `--user-data-dir=${join(tmp, `profile-${id}-${attempt}`)}`, '--force-device-scale-factor=1',
      `--window-size=${W},${H}`, `--screenshot=${shot}`, pathToFileURL(html).href,
    ], { encoding: 'utf8', timeout: 60_000 });
  }
  if (!existsSync(shot)) { console.error(`  FAILED ${id}: Chrome wrote no screenshot`); continue; }
  const ff = (args) => spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', shot, ...args], { encoding: 'utf8' });
  // (48.3) The PNG is only the fallback for browsers without WebP: a 256-colour palette
  // (error-diffused) halves it with no visible change.
  const p = ff(['-vf', 'split[a][b];[a]palettegen=max_colors=256:stats_mode=full[p];[b][p]paletteuse=dither=sierra2_4a', '-compression_level', '9', png]);
  const w = ff(['-c:v', 'libwebp', '-quality', '90', '-compression_level', '6', webp]);
  if (p.status !== 0 || w.status !== 0) { console.error(`  ENCODE FAILED ${id}: ${p.stderr}${w.stderr}`); continue; }
  console.log(`  back-${id}.png ${(statSync(png).size / 1024).toFixed(0)} KB, .webp ${(statSync(webp).size / 1024).toFixed(0)} KB`);
  ok++;
}
try { rmSync(tmp, { recursive: true, force: true }); } catch { /* Chrome may still hold its profile; the OS temp dir is cleaned later */ }
process.exit(ok === ids.length ? 0 : 1);
