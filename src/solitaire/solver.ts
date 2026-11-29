// ---------------------------------------------------------------------------
// Search-backed hints for the pile games (pure).
//
// FreeCell shows every card, so its hint may search for a WHOLE solution: a
// best-first search over states (budgeted, deduplicated by a canonical key) and
// the hint is the first move of the line it finds. The line is cached, so the
// next hint along it is instant.
//
// Klondike hides cards, so its search is HONEST: it never looks under a face-down
// card or into the stock. It plans only over what the player can see, up to the
// next real progress (a card to a foundation, a face-down card turned up, an empty
// column) and hints the first move of the shortest such plan.
// ---------------------------------------------------------------------------

import type { SCard } from './cards';
import type { Engine, PileMove } from './engine';
import { isCell, isFoundation, isTableau, type PileState } from './pileKit';

type PileEngine = Engine<PileState, PileMove>;

const cardKey = (c: SCard) => `${c.suit[0]}${c.rank}${c.up ? '' : '?'}`;
const pileKey = (p: readonly SCard[]) => p.map(cardKey).join(',');

/** Same position up to the order of the tableau columns and of the free cells. */
export function canonicalKey(s: PileState): string {
  const t: string[] = [];
  const c: string[] = [];
  const rest: string[] = [];
  for (const [id, p] of Object.entries(s.piles)) {
    if (isTableau(id)) t.push(pileKey(p));
    else if (isCell(id)) c.push(pileKey(p));
    else rest.push(`${id}:${pileKey(p)}`);
  }
  return `${t.sort().join('|')}#${c.sort().join('|')}#${rest.sort().join('|')}#${s.passes}`;
}

/** An exact key (pile ids matter) — for caching a line of moves. */
const exactKey = (s: PileState) => Object.keys(s.piles).sort().map((id) => `${id}:${pileKey(s.piles[id])}`).join('|');

const foundationCount = (s: PileState) => Object.entries(s.piles).reduce((n, [id, p]) => n + (isFoundation(id) ? p.length : 0), 0);

/** Moves worth trying: no foundation pull-backs, one representative empty cell / column. */
function candidates(e: PileEngine, s: PileState): PileMove[] {
  const out: PileMove[] = [];
  let emptyCell: string | null = null;
  let emptyCol: string | null = null;
  for (const [id, p] of Object.entries(s.piles)) {
    if (p.length) continue;
    if (isCell(id) && (emptyCell === null || id < emptyCell)) emptyCell = id;
    if (isTableau(id) && (emptyCol === null || id < emptyCol)) emptyCol = id;
  }
  for (const m of e.legal(s)) {
    if (m.t !== 'move') { out.push(m); continue; }
    if (isFoundation(m.from)) continue;
    const src = s.piles[m.from];
    const dst = s.piles[m.to];
    if (dst.length === 0 && isCell(m.to) && m.to !== emptyCell) continue;
    if (dst.length === 0 && isTableau(m.to)) {
      if (m.to !== emptyCol) continue;
      if (m.n === src.length && isTableau(m.from)) continue; // a whole column to an empty one
    }
    // A card from a cell to an empty cell is never useful.
    if (isCell(m.from) && isCell(m.to)) continue;
    out.push(m);
  }
  return out;
}

/** FreeCell distance-to-win estimate: cards still out, and cards buried above lower ones. */
function freeCellH(s: PileState): number {
  let h = (52 - foundationCount(s)) * 3;
  for (const [id, p] of Object.entries(s.piles)) {
    if (isCell(id)) { h += p.length; continue; }
    if (!isTableau(id)) continue;
    // Every card sitting above a lower card of the column must move off it first.
    let minRank = 99;
    for (const c of p) {
      if (c.rank > minRank) h += 1;
      minRank = Math.min(minRank, c.rank);
    }
  }
  return h;
}

/** A tiny binary min-heap. */
class Heap<T> {
  private a: { k: number; v: T }[] = [];
  get size() { return this.a.length; }
  push(k: number, v: T) {
    const a = this.a;
    a.push({ k, v });
    for (let i = a.length - 1; i > 0;) {
      const p = (i - 1) >> 1;
      if (a[p].k <= a[i].k) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop(): T | undefined {
    const a = this.a;
    if (!a.length) return undefined;
    const top = a[0];
    const last = a.pop()!;
    if (a.length) {
      a[0] = last;
      for (let i = 0; ;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < a.length && a[l].k < a[m].k) m = l;
        if (r < a.length && a[r].k < a[m].k) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top.v;
  }
}

interface Node { s: PileState; parent: Node | null; move: PileMove | null; depth: number }

const pathOf = (n: Node): PileMove[] => {
  const out: PileMove[] = [];
  for (let x: Node | null = n; x && x.move; x = x.parent) out.push(x.move);
  return out.reverse();
};

/**
 * A foundation move that can never hurt: the card is an Ace or a Two, or both
 * foundations of the other colour already hold the card below it (nothing could
 * ever need to be placed on it). Searching only that move prunes a lot.
 */
function safeFoundationMove(s: PileState, moves: PileMove[]): PileMove | null {
  const fs = Object.entries(s.piles).filter(([id]) => isFoundation(id)).map(([, p]) => p);
  const height = (red: boolean) => Math.min(...['hearts', 'diamonds', 'clubs', 'spades']
    .filter((suit) => (suit === 'hearts' || suit === 'diamonds') === red)
    .map((suit) => fs.find((p) => p.length && p[0].suit === suit)?.length ?? 0));
  for (const m of moves) {
    if (m.t !== 'move' || !isFoundation(m.to) || m.n !== 1) continue;
    const src = s.piles[m.from];
    const c = src[src.length - 1];
    const red = c.suit === 'hearts' || c.suit === 'diamonds';
    if (c.rank <= 2 || height(!red) >= c.rank - 1) return m;
  }
  return null;
}

/**
 * Best-first search for a full FreeCell solution from `s`, within `budget`
 * expanded states. Returns the line of moves, or null when none was found.
 */
export function solveFreeCell(e: PileEngine, s: PileState, budget = 25000, maxMs = 600): PileMove[] | null {
  if (e.won(s)) return [];
  // A wall-clock cap too: the hint runs on the UI thread, a slow phone must not freeze.
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const deadline = now() + maxMs;
  const seen = new Set<string>([canonicalKey(s)]);
  const open = new Heap<Node>();
  open.push(freeCellH(s), { s, parent: null, move: null, depth: 0 });
  for (let expanded = 0; open.size && expanded < budget; expanded++) {
    if ((expanded & 127) === 0 && now() > deadline) return null;
    const node = open.pop()!;
    const all = candidates(e, node.s);
    const safe = safeFoundationMove(node.s, all);
    for (const m of safe ? [safe] : all) {
      const next = e.apply(node.s, m);
      if (!next) continue;
      const key = canonicalKey(next);
      if (seen.has(key)) continue;
      seen.add(key);
      const child: Node = { s: next, parent: node, move: m, depth: node.depth + 1 };
      if (e.won(next)) return pathOf(child);
      // Mostly greedy (fast), a little weight on the length keeps lines sane.
      open.push(freeCellH(next) + child.depth * 0.5, child);
    }
  }
  return null;
}

/** Cached FreeCell lines: the exact position → the rest of its line. */
const lines = new Map<string, PileMove[]>();
const LINE_CACHE = 400;
/** Positions the search gave up on (the hint falls back to the greedy pick there). */
const failed = new Set<string>();

/** The FreeCell hint: the next move of a full solution, or null when none was found. */
export function freeCellSolverHint(e: PileEngine, s: PileState): PileMove | null {
  const key = exactKey(s);
  const cached = lines.get(key);
  if (cached && cached.length) return cached[0];
  if (failed.has(key)) return null;
  const line = solveFreeCell(e, s);
  if (!line || !line.length) {
    if (failed.size > 50) failed.clear();
    failed.add(key); // do not search the same position again on the next press
    return null;
  }
  // Remember every position along the line, so following the hints costs nothing.
  let cur = s;
  for (let i = 0; i < line.length; i++) {
    if (lines.size >= LINE_CACHE) lines.delete(lines.keys().next().value as string);
    lines.set(exactKey(cur), line.slice(i));
    const next = e.apply(cur, line[i]);
    if (!next) break;
    cur = next;
  }
  return line[0];
}

// ---------------------------------------------------------------------------
// Klondike: honest look-ahead.
// ---------------------------------------------------------------------------

const faceDown = (s: PileState) => Object.entries(s.piles).reduce((n, [id, p]) => n + (isTableau(id) ? p.filter((c) => !c.up).length : 0), 0);
const emptyCols = (s: PileState) => Object.entries(s.piles).filter(([id, p]) => isTableau(id) && p.length === 0).length;

/**
 * The first move of the shortest visible plan (≤ `depth` moves, no stock) that makes
 * real progress: a face-down card turned up, a card to a foundation or a new empty
 * column. Moves that would turn up a card end the plan there — what is under a
 * face-down card is never used. Null when no such plan exists.
 */
export function lookaheadHint(e: PileEngine, s: PileState, depth = 4, budget = 4000): PileMove | null {
  const down0 = faceDown(s);
  const found0 = foundationCount(s);
  const empty0 = emptyCols(s);
  const progress = (n: PileState) => faceDown(n) < down0 || foundationCount(n) > found0 || emptyCols(n) > empty0;
  let frontier: Node[] = [{ s, parent: null, move: null, depth: 0 }];
  const seen = new Set<string>([canonicalKey(s)]);
  let expanded = 0;
  for (let d = 0; d < depth && frontier.length; d++) {
    const next: Node[] = [];
    // Prefer finishing faster: among plans of equal length, a reveal beats a foundation
    // move beats a new empty column (the order the scores below give).
    let best: { score: number; node: Node } | null = null;
    for (const node of frontier) {
      if (++expanded > budget) break;
      for (const m of candidates(e, node.s)) {
        if (m.t === 'stock') continue;
        const n2 = e.apply(node.s, m);
        if (!n2) continue;
        const key = canonicalKey(n2);
        if (seen.has(key)) continue;
        seen.add(key);
        const child: Node = { s: n2, parent: node, move: m, depth: d + 1 };
        // A card to a foundation counts only when it is safe there (it may be needed
        // on the tableau otherwise) — unless that same move turns up a card.
        const unsafeHome = m.t === 'move' && isFoundation(m.to) && faceDown(n2) >= down0 && !safeFoundationMove(node.s, [m]);
        if (!unsafeHome && progress(n2)) {
          const score = (faceDown(n2) < down0 ? 4 : 0) + (foundationCount(n2) > found0 ? 2 : 0) + (emptyCols(n2) > empty0 ? 1 : 0);
          if (!best || score > best.score) best = { score, node: child };
          continue;
        }
        next.push(child);
      }
    }
    if (best) return pathOf(best.node)[0];
    frontier = next;
  }
  return null;
}
