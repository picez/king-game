// ---------------------------------------------------------------------------
// SOLITAIRE layout-QA harness. Dev-only — never bundled (lives under scripts/).
//
// Mounts the REAL `SolitaireGame` screen for one variant so
// `scripts/solitaire-layout-qa.mjs` can measure real bounding boxes.
//
// Query params: v=<VariantKey>  seed=<n>  dir=ltr|rtl  lang=en|uk|de|ar
//               deep=<n>  — stress: pile n extra face-up cards onto column t0
//                           (a long run, as late in a Spider / Klondike game)
//               moves=<n> — play n greedy hint moves first (a mid-game board)
//               won=1     — show the win card
// ---------------------------------------------------------------------------

import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../src/App.css';
import '../../src/styles/solitaire.css';
import { LangProvider, preloadInitialLang } from '../../src/i18n';
import SolitaireGame from '../../src/ui/solitaire/SolitaireGame';
import { hint, newSession, type Session } from '../../src/solitaire/session';
import { emptyStats } from '../../src/solitaire/stats';
import { isVariantKey } from '../../src/solitaire/engine';
import type { PileState } from '../../src/solitaire/pileKit';

const qs = new URLSearchParams(location.search);
const dir = qs.get('dir') === 'rtl' ? 'rtl' : 'ltr';
const lang = qs.get('lang') ?? (dir === 'rtl' ? 'ar' : 'en');
const v = qs.get('v') ?? 'klondike-1';
const seed = Number(qs.get('seed') ?? 7);
const deep = Number(qs.get('deep') ?? 0);
const moves = Number(qs.get('moves') ?? 0);
const won = qs.get('won') === '1';

document.documentElement.dir = dir;
document.documentElement.lang = lang;
try { localStorage.setItem('king.lang.v1', lang); } catch { /* ignore */ }

function build(): Session {
  if (!isVariantKey(v)) throw new Error(`unknown variant ${v}`);
  let s = newSession(v, seed);
  for (let i = 0; i < moves; i++) {
    const h = hint(s);
    if (!h.move) break;
    s = h.session;
  }
  if (deep > 0) {
    // Layout stress only (not a legal position): move cards from other columns onto t0.
    const st = structuredClone(s.states[s.states.length - 1]) as PileState;
    const donors = Object.keys(st.piles).filter((p) => p.startsWith('t') && p !== 't0');
    let left = deep;
    for (const d of donors) {
      while (left > 0 && st.piles[d].length > 1) { st.piles.t0.push({ ...st.piles[d].pop()!, up: true }); left--; }
    }
    s = { ...s, states: [...s.states.slice(0, -1), st] };
  }
  return won ? { ...s, finished: 'won', elapsedMs: 754_000 } : s;
}

function Harness() {
  const [s, setS] = useState(build);
  return <SolitaireGame session={s} stats={emptyStats()} ranked={won ? { kind: 'ranked', board: 'all', rank: 3, ms: 754_000 } as never : null}
    onChange={setS} onNewDeal={() => {}} onExit={() => {}} />;
}

void preloadInitialLang().then(() => {
  createRoot(document.getElementById('root')!).render(<StrictMode><LangProvider><Harness /></LangProvider></StrictMode>);
  requestAnimationFrame(() => requestAnimationFrame(() => { (window as { __solReady?: boolean }).__solReady = true; }));
});
