// ---------------------------------------------------------------------------
// SOLITAIRE layout QA gate.
//
//   node scripts/solitaire-layout-qa.mjs [--shots <dir>] [--only <substr>]
//
// Mounts the REAL `SolitaireGame` screen (scripts/layout-harness/solitaire.html) for
// every variant and asserts on real `getBoundingClientRect()` values in a real
// browser, at 360 / 390 phones, a short 360×640 phone, a landscape phone and desktop,
// in LTR and Arabic RTL, including stress boards with very long columns.
//
// What it proves:
//   • the screen fits the viewport — no page scroll in either direction;
//   • every card / empty pile is fully inside the table (nothing clipped away);
//   • different piles never overlap; every column card shows an edge (face down)
//     or its corner index (face up, ≥8 px);
//   • the action buttons are ≥44 px tall, on screen, and do not overlap;
//   • the top bar items do not overlap; the win card fits on screen;
//   • nothing renders NaN / undefined.
// ---------------------------------------------------------------------------

import { get } from 'node:http';
import { mkdirSync, writeFileSync } from 'node:fs';
import { openOwnedPage, applyViewport, provePage, CdpSession } from './lib/cdp-owned-target.mjs';
import { runWithQaRuntime } from './lib/qa-processes.mjs';

const CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const CDP_PORT = 9271;
const VITE_PORT = 5221;
const BASE = `http://localhost:${VITE_PORT}/scripts/layout-harness/solitaire.html`;

const args = process.argv.slice(2);
const SHOTS = args.includes('--shots') ? args[args.indexOf('--shots') + 1] : null;
const ONLY = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitHttp(url, timeout = 90000) {
  const start = Date.now();
  for (;;) {
    try { await new Promise((res, rej) => get(url, (r) => { r.resume(); res(r.statusCode); }).on('error', rej)); return; }
    catch { if (Date.now() - start > timeout) throw new Error(`not up: ${url}`); await sleep(200); }
  }
}
class CDP extends CdpSession {}

const SETTLE = `(async () => {
  if (document.fonts && document.fonts.ready) await document.fonts.ready;
  for (let i = 0; i < 80 && !(window.__solReady === true && document.querySelector('.sol-board, .hearts-board')); i++) await new Promise(r => setTimeout(r, 50));
  await new Promise((r) => requestAnimationFrame(() => r()));
  await new Promise((r) => requestAnimationFrame(() => r()));
  return { ready: !!document.querySelector('.sol-board, .hearts-board') };
})()`;

const PROBE = `JSON.stringify((() => {
  const S = 0.5;
  const vw = window.innerWidth, vh = window.innerHeight;
  const rect = (el) => { const r = el.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; };
  const live = (r) => r.w > 0.5 && r.h > 0.5;
  const all = (sel, root) => [...(root || document).querySelectorAll(sel)].filter((e) => live(rect(e)));
  const hit = (a, b) => a.l < b.r - S && b.l < a.r - S && a.t < b.b - S && b.t < a.b - S;
  const inside = (c, p) => c.l >= p.l - S && c.r <= p.r + S && c.t >= p.t - S && c.b <= p.b + S;
  const R = (n) => Math.round(n);
  const v = [];
  const add = (kind, detail) => v.push(kind + ': ' + detail);

  // 1. the screen fits — no page scroll.
  const de = document.documentElement;
  if (de.scrollWidth > vw + 1) add('page-overflow-x', de.scrollWidth + '>' + vw);
  if (de.scrollHeight > vh + 1) add('page-overflow-y', de.scrollHeight + '>' + vh);

  const table = document.querySelector('.sol-table');
  if (!table) return { violations: ['table-missing'], cw: 0, cards: 0 };
  const tr = rect(table);
  const hearts = !!document.querySelector('.hearts-board');
  const piles = !!document.querySelector('.sol-board--piles');

  // 2. every card / base is fully inside the table.
  const slots = all('.sol-table .sol-slot, .sol-table .sol-base, .sol-table .hearts-trick__card');
  for (const el of slots) {
    const r = rect(el);
    if (!inside(r, tr)) add('clipped', (el.getAttribute('data-drop') || el.className.split(' ')[0]) + ' ' + R(r.l) + ',' + R(r.t) + '..' + R(r.r) + ',' + R(r.b) + ' table ' + R(tr.l) + ',' + R(tr.t) + '..' + R(tr.r) + ',' + R(tr.b));
  }
  const firstCard = document.querySelector('.sol-table .card');
  const cw = firstCard ? R(rect(firstCard).w) : 0;
  if (cw && cw < 26) add('card-too-small', cw + 'px');

  // 3. pile boards: piles never overlap each other; each card of a column shows a strip.
  if (piles) {
    const by = new Map();
    for (const el of all('.sol-board--piles .sol-slot, .sol-board--piles .sol-base')) {
      const id = el.getAttribute('data-drop'); if (!id) continue;
      const r = rect(el); const u = by.get(id);
      by.set(id, u ? { l: Math.min(u.l, r.l), t: Math.min(u.t, r.t), r: Math.max(u.r, r.r), b: Math.max(u.b, r.b) } : r);
      if (el.classList.contains('sol-slot') && /^t/.test(id)) {
        (by.get('__tops:' + id) || by.set('__tops:' + id, []).get('__tops:' + id)).push({ t: r.t, up: !el.querySelector('.card__back') });
      }
    }
    const ids = [...by.keys()].filter((k) => !k.startsWith('__'));
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      if (hit(by.get(ids[i]), by.get(ids[j]))) add('pile-overlap', ids[i] + '|' + ids[j]);
    }
    for (const [k, tops] of by) {
      if (!k.startsWith('__tops:')) continue;
      // The strip of card i is what the card above it leaves visible: a face-down card
      // needs an edge (≥2 px), a face-up one its corner index (8 px, −1 px for rounding to whole px).
      tops.sort((a, b) => a.t - b.t);
      for (let i = 1; i < tops.length; i++) {
        const strip = tops[i].t - tops[i - 1].t, need = tops[i - 1].up ? 7 : 2;
        if (strip < need) { add('strip-too-thin', k.slice(7) + ' #' + (i - 1) + (tops[i - 1].up ? ' up ' : ' down ') + strip.toFixed(1) + 'px'); break; }
      }
    }
  }

  // 4. Hearts: the hand and the four seats are on screen and apart.
  if (hearts) {
    for (const el of all('.hearts-hand .sol-slot')) { const r = rect(el); if (r.l < -S || r.r > vw + S || r.b > vh + S) add('hand-off-screen', R(r.l) + '..' + R(r.r)); }
    const seats = all('.hearts-seat').map(rect);
    for (let i = 0; i < seats.length; i++) for (let j = i + 1; j < seats.length; j++) if (hit(seats[i], seats[j])) add('seat-overlap', i + '|' + j);
  }

  // 5. action buttons: tap-sized, on screen, apart; the bar sits below the table.
  const btns = all('.sol-actions .btn').map(rect);
  for (const [i, r] of btns.entries()) {
    if (r.h < 43.5) add('touch-target', 'action' + i + ' h' + R(r.h));
    if (r.l < -S || r.r > vw + S || r.b > vh + S) add('action-off-screen', 'action' + i);
  }
  for (let i = 0; i < btns.length; i++) for (let j = i + 1; j < btns.length; j++) if (hit(btns[i], btns[j])) add('action-overlap', i + '|' + j);
  const nav = document.querySelector('.sol-actions');
  if (nav && hit(rect(nav), tr)) add('actions-over-table', '');
  for (const el of all('.sol-actions .sol-act__label')) if (el.scrollWidth > el.clientWidth + 1) add('label-clipped', el.textContent);

  // 6. top bar items apart and on screen.
  const bar = [...document.querySelectorAll('.sol-bar > *')].map(rect).filter(live);
  for (let i = 0; i < bar.length; i++) {
    if (bar[i].r > vw + S || bar[i].l < -S) add('bar-off-screen', 'item' + i);
    for (let j = i + 1; j < bar.length; j++) if (hit(bar[i], bar[j])) add('bar-overlap', i + '|' + j);
  }

  // 7. the win card fits on screen (or scrolls inside itself).
  const box = document.querySelector('.sol-modal__box');
  if (box) {
    const r = rect(box);
    if (r.l < -S || r.r > vw + S || r.t < -S || r.b > vh + S) add('modal-off-screen', R(r.t) + '..' + R(r.b) + ' / ' + vh);
    for (const b of all('.sol-modal__box .btn')) { const br = rect(b); if (br.h < 43.5) add('modal-touch-target', R(br.h)); }
  }

  const text = document.body.textContent || '';
  for (const bad of ['NaN', 'undefined', 'Infinity']) if (text.includes(bad)) add('bad-text', bad);

  return { violations: v, cw, cards: all('.sol-table .card').length };
})())`;

const VIEWPORTS = [
  { tag: '360', w: 360, h: 800, mobile: true },
  { tag: '360s', w: 360, h: 640, mobile: true },
  { tag: '390', w: 390, h: 844, mobile: true },
  { tag: 'land', w: 844, h: 390, mobile: true },
  { tag: 'desktop', w: 1280, h: 800, mobile: false },
];

const VARIANTS = ['klondike-1', 'klondike-3', 'spider-1', 'spider-4', 'freecell', 'pyramid', 'tripeaks', 'yukon', 'forty-thieves', 'scorpion', 'golf', 'hearts'];
function scenarios() {
  return [
    ...VARIANTS.map((vk) => ({ name: vk, q: `v=${vk}` })),
    { name: 'klondike-mid', q: 'v=klondike-3&moves=40' },
    { name: 'spider-mid', q: 'v=spider-2&moves=60' },
    { name: 'tripeaks-mid', q: 'v=tripeaks&moves=20' },
    { name: 'hearts-mid', q: 'v=hearts&moves=20' },
    // Stress = the longest column each game really produces (a full King→Ace run on
    // top of its deal), not more: Klondike 20, Spider 5 down + 21, Yukon 21, FreeCell 20.
    { name: 'klondike-deep', q: 'v=klondike-1&deep=19' },
    { name: 'spider-deep', q: 'v=spider-2&deep=20' },
    { name: 'yukon-deep', q: 'v=yukon&deep=20' },
    { name: 'freecell-deep', q: 'v=freecell&deep=13' },
    { name: 'forty-deep', q: 'v=forty-thieves&deep=15' },
    { name: 'won', q: 'v=klondike-1&won=1' },
    { name: 'rtl-klondike', q: 'v=klondike-1&dir=rtl&lang=ar' },
    { name: 'rtl-spider-deep', q: 'v=spider-2&deep=20&dir=rtl&lang=ar' },
    { name: 'rtl-hearts', q: 'v=hearts&dir=rtl&lang=ar' },
    { name: 'rtl-pyramid', q: 'v=pyramid&dir=rtl&lang=ar' },
    { name: 'rtl-won', q: 'v=freecell&won=1&dir=rtl&lang=ar' },
    { name: 'uk-freecell', q: 'v=freecell&lang=uk' },
    { name: 'de-forty', q: 'v=forty-thieves&lang=de' },
  ];
}

async function run() {
  const failures = [];
  let checks = 0;
  await runWithQaRuntime({
    name: 'kg-solitaire-qa', vitePort: VITE_PORT, cdpPort: CDP_PORT, chromePath: CHROME,
    chromeArgs: ['--disable-gpu', '--hide-scrollbars'], failures,
  }, async () => {
    await waitHttp(`${BASE}?v=klondike-1`, 90000);
    const owned = await openOwnedPage(CDP_PORT, CDP);
    const cdp = owned.cdp;
    try {
      for (const vp of VIEWPORTS) {
        await applyViewport(owned, vp, { screenWidth: vp.w, screenHeight: vp.h });
        console.log(`\n[${vp.tag} ${vp.w}x${vp.h}] target ${owned.targetId}`);
        for (const sc of scenarios().filter((x) => !ONLY || x.name.includes(ONLY))) {
          const url = `${BASE}?${sc.q}`;
          cdp.setContext(`${vp.tag} ${sc.name}`);
          await applyViewport(owned, vp, { screenWidth: vp.w, screenHeight: vp.h });
          await cdp.send('Page.navigate', { url });
          let mounted = false;
          for (let i = 0; i < 80; i++) {
            if (await cdp.evaluate(`!!document.querySelector('.sol-screen')`)) { mounted = true; break; }
            await sleep(100);
          }
          if (!mounted) { failures.push(`${vp.tag} ${sc.name}: the screen did not render`); continue; }
          const proof = await provePage(owned, vp, url, `${vp.tag} ${sc.name}`);
          if (proof.length) { failures.push(...proof); continue; }
          const settled = await cdp.evaluate(SETTLE);
          if (!settled || settled.ready !== true) { failures.push(`${vp.tag} ${sc.name}: board never rendered`); continue; }
          const res = JSON.parse(await cdp.evaluate(PROBE));
          checks++;
          if (res.cards < 8) failures.push(`${vp.tag} ${sc.name}: only ${res.cards} cards rendered`);
          for (const violation of res.violations) failures.push(`${vp.tag} ${sc.name}: ${violation}`);
          if (SHOTS) {
            const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
            if (shot?.result?.data) writeFileSync(`${SHOTS}/${vp.tag}-${sc.name}.png`, Buffer.from(shot.result.data, 'base64'));
          }
          console.log(`  ${sc.name.padEnd(16)} cw${String(res.cw).padStart(3)} n${String(res.cards).padStart(3)} ${res.violations.length ? `FAIL(${res.violations.length}) ${res.violations.slice(0, 2).join(' | ')}` : 'ok'}`);
        }
      }
    } finally {
      await owned.close();
    }
  });

  console.log(`\n${checks} solitaire layout checks run.`);
  if (failures.length) {
    const byKind = new Map();
    for (const f of failures) {
      const kind = (f.match(/: ([a-z][a-z-]+):/) ?? [, 'other'])[1];
      byKind.set(kind, (byKind.get(kind) ?? 0) + 1);
    }
    console.log(`\n${failures.length} VIOLATION(S) by kind:`);
    for (const [kind, count] of [...byKind].sort((a, b) => b[1] - a[1])) console.log(`  ${String(count).padStart(5)}  ${kind}`);
    console.log('\nfirst 60:');
    for (const f of failures.slice(0, 60)) console.log('  - ' + f);
    return 1;
  }
  console.log('SOLITAIRE LAYOUT OK — screen fits, nothing clipped, piles apart, 44px actions, LTR + RTL.');
  return 0;
}

process.exit(await run());
