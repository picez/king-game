// Pile-game board (S2): Klondike, Spider, FreeCell, Yukon, Forty Thieves, Scorpion, Golf (Stage 56).
// A top row (stock / waste / cells / foundations) and the tableau; every card is
// absolutely placed so long columns compress to fit the screen height.

import type { CSSProperties } from 'react';
import type { Rank } from '../../models/types';
import CardView from '../components/CardView';
import { toViewCard, type SCard } from '../../solitaire/cards';
import type { PileMove, VariantKey } from '../../solitaire/engine';
import type { PileState } from '../../solitaire/pileKit';
import { engineFor } from '../../solitaire/registry';
import type { Selection } from '../../solitaire/tap';
import { useCardDrag, type BoardInput } from './useCardDrag';

export interface PileLayout { top: (string | null)[]; tableau: string[]; cols: number; wasteFan: number }

export function pileLayout(key: VariantKey): PileLayout {
  const f = (n: number) => Array.from({ length: n }, (_, i) => `f${i}`);
  const t = (n: number) => Array.from({ length: n }, (_, i) => `t${i}`);
  if (key.startsWith('klondike')) return { top: ['s', 'w', null, ...f(4)], tableau: t(7), cols: 7, wasteFan: key === 'klondike-3' ? 3 : 1 };
  if (key.startsWith('spider')) return { top: ['s', null, ...f(8)], tableau: t(10), cols: 10, wasteFan: 1 };
  if (key === 'freecell') return { top: ['c0', 'c1', 'c2', 'c3', ...f(4)], tableau: t(8), cols: 8, wasteFan: 1 };
  if (key === 'yukon') return { top: [null, null, null, ...f(4)], tableau: t(7), cols: 7, wasteFan: 1 };
  if (key === 'scorpion') return { top: ['s', null, null, ...f(4)], tableau: t(7), cols: 7, wasteFan: 1 };
  if (key === 'golf') return { top: ['s', 'w'], tableau: t(7), cols: 7, wasteFan: 3 };
  return { top: ['s', 'w', ...f(8)], tableau: t(10), cols: 10, wasteFan: 1 }; // forty-thieves
}

export const HIDDEN = { suit: 'spades', rank: '?' as Rank, value: 0 } as const;
export const GAP = 4;
/** Column fan in card heights: a face-down strip, a face-up corner; FLOOR = tightest normal fan. */
const DOWN = 0.12;
const UP = 0.36;
const FLOOR = 0.35;

/** Card width for a board of `cols` columns in a w × h box (art ratio 1.59). */
export function cardWidth(w: number, h: number, cols: number, rowsOfCards: number): number {
  const byW = (w - GAP * (cols - 1)) / cols;
  const byH = h / (rowsOfCards * 1.59);
  return Math.max(26, Math.floor(Math.min(byW, byH, 104)));
}

/** Smallest edge a face-down card keeps when a long column is squeezed. */
const MIN_DOWN_PX = 3;
/** Smallest step that still shows a face-up card's corner index. */
const MIN_UP_PX = 8;

/**
 * The card width for a pile board (pure): the generous 3.2-row size, made smaller
 * until every column fits under the top row with its strips at least FLOOR of the
 * normal fan and never under MIN_UP_PX / MIN_DOWN_PX. Bottoms out at 26 px.
 */
export function fitCardWidth(width: number, height: number, cols: number, columns: { up: number; down: number }[]): number {
  let cw = cardWidth(width, height - GAP * 4, cols, 3.2);
  for (; cw > 26; cw--) {
    const ch = Math.round(cw * 1.59);
    const upPx = Math.max(MIN_UP_PX, ch * UP * FLOOR);
    const downPx = Math.max(MIN_DOWN_PX, ch * DOWN * FLOOR);
    // top row + gaps + the column's last (whole) card + every strip above it
    if (columns.every((c) => ch * 2 + GAP * 4 + c.up * upPx + c.down * downPx <= height)) break;
  }
  return cw;
}

/**
 * How much to squeeze a column's fan to fit `avail` px (pure). Face-down strips give
 * way first (down to a MIN_DOWN_PX edge) so face-up cards keep their corner index
 * readable; only then do face-up steps shrink. Never overflows `avail`.
 */
export function fanScale(nUp: number, nDown: number, up: number, down: number, avail: number): { ku: number; kd: number } {
  const needUp = nUp * up;
  const needDown = nDown * down;
  if (needUp + needDown <= avail) return { ku: 1, kd: 1 };
  const room = Math.max(0, avail);
  const kdMin = down > 0 ? Math.min(1, MIN_DOWN_PX / down) : 1;
  let kd = needDown > 0 ? Math.min(1, Math.max(kdMin, (room - needUp) / needDown)) : 1;
  let ku = needUp > 0 ? Math.min(1, Math.max(0, (room - needDown * kd) / needUp)) : 1;
  if (needDown * kd + needUp * ku > room + 1e-6) { kd = needDown > 0 ? room / needDown : 1; ku = 0; }
  return { ku, kd };
}

interface Props {
  variant: VariantKey;
  state: PileState;
  /** Guide only: a card picked by taps (the game itself is played by dragging). */
  selection?: Selection;
  hint: PileMove | null;
  input: BoardInput;
  width: number;
  height: number;
}

export default function PileBoard({ variant, state, selection = null, hint, input, width, height }: Props) {
  const drag = useCardDrag(input);
  const L = pileLayout(variant);
  // Card size also answers to the LONGEST column, which must fit under the top row
  // with readable strips — or its last cards were clipped off the table (unreachable).
  const cw = fitCardWidth(width - 1, height, L.cols, L.tableau.map((p) => {
    const above = (state.piles[p] ?? []).slice(0, -1);
    const up = above.filter((c) => c.up).length;
    return { up, down: above.length - up };
  }));
  const ch = Math.round(cw * 1.59);
  const step = cw + GAP;
  const boardW = step * L.cols - GAP;
  const tabTop = ch + GAP * 3;
  const tabH = Math.max(ch, height - tabTop - GAP);
  const style = { '--sol-cw': `${cw}px`, '--sol-ch': `${ch}px`, width: boardW, height: tabTop + tabH } as CSSProperties;

  const hintFrom = hint && hint.t === 'move' ? hint.from : null;
  const hintN = hint && hint.t === 'move' ? hint.n : 0;
  const hintTo = hint && hint.t === 'move' ? hint.to : hint?.t === 'stock' ? 's' : null;
  const selected = (pile: string, i: number, len: number) => selection?.kind === 'pile' && selection.pile === pile && i >= len - selection.n;
  const hinted = (pile: string, i: number, len: number) => hintFrom === pile && i >= len - hintN;

  // A face-up card picks up itself and everything on it — only when the rules let that
  // group move as one (Spider: a broken run cannot be lifted at all); the stock is tapped.
  const engine = engineFor(variant);
  const liftable = (pile: string, n: number) => !engine.canPick || engine.canPick(state, pile, n);
  const card = (c: SCard, pile: string, i: number, cards: SCard[], pos: CSSProperties, movable = true) => {
    const len = cards.length;
    const isStock = pile === 's';
    const canDrag = movable && !isStock && c.up && liftable(pile, len - i);
    return (
      <div key={c.id} className={`sol-slot${canDrag ? ' sol-slot--drag' : ''}`} style={drag.dragStyle(c.id, pos)} data-drop={pile}
        onPointerDown={canDrag ? (e) => drag.start(e, { kind: 'pile', pile, n: len - i, ids: cards.slice(i).map((x) => x.id) }) : undefined}>
        <CardView
          card={c.up ? toViewCard(c) : (HIDDEN as never)}
          size="table"
          selected={selected(pile, i, len)}
          highlight={hinted(pile, i, len) || (isStock && hintTo === 's')}
          onClick={isStock ? input.onStock : undefined}
        />
      </div>
    );
  };

  const base = (pile: string, x: number, y: number, label: string) => {
    const cls = `sol-base${hintTo === pile ? ' sol-base--hint' : ''}${drag.dragging && pile !== 's' ? ' sol-base--target' : ''}`;
    const mark = pile === 's' ? (variant.startsWith('klondike') ? '↻' : '') : pile.startsWith('f') && !variant.startsWith('spider') && variant !== 'scorpion' ? 'A' : '';
    return pile === 's'
      ? <button key="base-s" type="button" aria-label={label} className={cls} style={{ left: x, top: y }} onClick={input.onStock}>{mark}</button>
      : <div key={`base-${pile}`} aria-hidden="true" className={cls} style={{ left: x, top: y }} data-drop={pile}>{mark}</div>;
  };

  const out: JSX.Element[] = [];
  L.top.forEach((pile, col) => {
    if (!pile) return;
    const x = col * step;
    const cards = state.piles[pile] ?? [];
    out.push(base(pile, x, 0, pile));
    if (pile === 'w' && cards.length) {
      const fan = cards.slice(-L.wasteFan);
      fan.forEach((c, k) => {
        const isTop = k === fan.length - 1;
        out.push(card(c, 'w', cards.length - fan.length + k, cards, { left: x + k * Math.round(cw * 0.32), top: 0, zIndex: k + 1 }, isTop));
      });
      return;
    }
    if (pile === 's' && cards.length) {
      out.push(card(cards[cards.length - 1], 's', cards.length - 1, cards, { left: x, top: 0 }));
      out.push(<span key="s-count" className="sol-count" style={{ left: x, top: ch - 18 }}>{variant.startsWith('spider') ? Math.ceil(cards.length / 10) : cards.length}</span>);
      return;
    }
    if (cards.length) out.push(card(cards[cards.length - 1], pile, cards.length - 1, cards, { left: x, top: 0 }, !pile.startsWith('f') || !variant.startsWith('spider')));
  });

  L.tableau.forEach((pile, col) => {
    const x = col * step;
    const cards = state.piles[pile];
    out.push(base(pile, x, tabTop, pile));
    // The whole column (down to the bottom of the table) takes a drop.
    out.push(<div key={`zone-${pile}`} className="sol-zone" style={{ left: x - GAP / 2, top: tabTop, width: step, height: tabH }} data-drop={pile} />);
    if (!cards.length) return;
    // Offsets: closed cards show a thin strip, open ones their corner; compress to fit.
    // Generous when there is room (the corner index is easy to read), compressed when not.
    const down = ch * DOWN;
    const up = ch * UP;
    const above = cards.slice(0, -1);
    const nUp = above.filter((c) => c.up).length;
    const { ku, kd } = fanScale(nUp, above.length - nUp, up, down, tabH - ch);
    let y = tabTop;
    cards.forEach((c, i) => {
      out.push(card(c, pile, i, cards, { left: x, top: Math.round(y), zIndex: i + 1 }, c.up));
      y += c.up ? up * ku : down * kd;
    });
  });

  return <div className="sol-board sol-board--piles" style={style}>{out}</div>;
}
