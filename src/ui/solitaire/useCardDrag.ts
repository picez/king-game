// Drag-and-drop for the solitaire boards. A card (or the run under it) follows
// the finger; on release the target is the `data-drop="<pile id>"` element the
// DRAGGED CARD overlaps most (player feedback 2026-11-27: "перенос карт жорсткий"
// — a card visibly on a pile snapped back because the pointer itself sat in the
// gap). The point under the pointer is only the fallback. A press without a drag
// is a tap; two taps on the same card within DOUBLE_MS are a double tap.

import { useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import type { DragFrom } from '../../solitaire/tap';

/** What is picked up, with the ids of every card that moves with it. */
export type DragSource = DragFrom & { ids: number[] };

/** How a board reports the player's input. */
export interface BoardInput {
  /** The stock was tapped. */
  onStock: () => void;
  /** Released over `target` (a data-drop value, or null over nothing); an illegal drop just snaps back. */
  onDrop: (from: DragFrom, target: string | null) => void;
  /** A press without movement; `double` on the second tap of a double tap. */
  onTap: (from: DragFrom, double: boolean) => void;
}
type DragHandlers = Pick<BoardInput, 'onDrop' | 'onTap'>;

const MOVE_PX = 6;
const DOUBLE_MS = 350;
/** Share of the dragged card that must cover a target for it to count. */
const MIN_COVER = 0.08;

interface Live { ids: number[]; dx: number; dy: number }

/** A rectangle in viewport pixels. */
export interface Box { left: number; top: number; right: number; bottom: number }
/** A drop candidate: its data-drop id and where it is on screen. */
export interface DropCandidate { id: string; box: Box }

const overlap = (a: Box, b: Box) =>
  Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
  Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));

/**
 * The target the dragged card covers most (pure). Candidates with id `exclude`
 * (the pile it came from) never win; a tiny graze (< MIN_COVER of the card) does
 * not count, so brushing a neighbour does not steal the drop.
 */
export function bestDropTarget(card: Box, candidates: DropCandidate[], exclude: string | null): string | null {
  const area = (card.right - card.left) * (card.bottom - card.top);
  if (area <= 0) return null;
  let best: string | null = null;
  let bestArea = area * MIN_COVER;
  for (const c of candidates) {
    if (c.id === exclude) continue;
    const a = overlap(card, c.box);
    if (a > bestArea) { best = c.id; bestArea = a; }
  }
  return best;
}

const keyOf = (s: DragSource) => (s.kind === 'pile' ? `p:${s.pile}:${s.n}` : `c:${s.id}`);

/** The drop target under a viewport point (dragged cards are pointer-events: none). */
export function dropTargetAt(x: number, y: number): string | null {
  if (typeof document === 'undefined' || !document.elementsFromPoint) return null;
  for (const el of document.elementsFromPoint(x, y)) {
    const hit = (el as HTMLElement).closest?.('[data-drop]');
    if (hit) return hit.getAttribute('data-drop');
  }
  return null;
}

/** The target the dragged lead card covers at release, from the live layout. */
function coveredTarget(lead: HTMLElement, src: DragSource, dx: number, dy: number): string | null {
  if (typeof document === 'undefined' || !lead.isConnected) return null;
  // The rect from before this frame's re-render + the final offset = where the card is now.
  const r = lead.getBoundingClientRect();
  const t = /translate\(([-\d.]+)px, ([-\d.]+)px\)/.exec(lead.style.transform);
  const ox = dx - (t ? Number(t[1]) : 0);
  const oy = dy - (t ? Number(t[2]) : 0);
  const card: Box = { left: r.left + ox, top: r.top + oy, right: r.right + ox, bottom: r.bottom + oy };
  const exclude = src.kind === 'pile' ? src.pile : lead.getAttribute('data-drop');
  const candidates: DropCandidate[] = [];
  for (const el of Array.from(document.querySelectorAll<HTMLElement>('[data-drop]'))) {
    if (el === lead || el.style.pointerEvents === 'none') continue; // the dragged cards themselves
    const id = el.getAttribute('data-drop');
    if (!id) continue;
    const b = el.getBoundingClientRect();
    candidates.push({ id, box: { left: b.left, top: b.top, right: b.right, bottom: b.bottom } });
  }
  return bestDropTarget(card, candidates, exclude);
}

export function useCardDrag(handlers: DragHandlers) {
  const [live, setLive] = useState<Live | null>(null);
  const lastTap = useRef<{ key: string; at: number } | null>(null);
  const h = useRef(handlers);
  h.current = handlers;

  function start(e: ReactPointerEvent, src: DragSource) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault(); // no text selection / native image drag
    const lead = e.currentTarget as HTMLElement;
    const x0 = e.clientX;
    const y0 = e.clientY;
    let moved = false;
    // One React update per animation frame, not per pointer event (smooth on slow phones).
    let frame = 0;
    let pending: Live | null = null;
    const flush = () => { frame = 0; if (pending) setLive(pending); };
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - x0;
      const dy = ev.clientY - y0;
      if (!moved && Math.hypot(dx, dy) < MOVE_PX) return;
      moved = true;
      pending = { ids: src.ids, dx, dy };
      if (!frame) frame = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(flush) : (flush(), 0);
    };
    const stop = () => {
      if (frame && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame);
      frame = 0;
      pending = null;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
    };
    const up = (ev: PointerEvent) => {
      stop();
      if (moved) {
        const target = coveredTarget(lead, src, ev.clientX - x0, ev.clientY - y0) ?? dropTargetAt(ev.clientX, ev.clientY);
        setLive(null);
        lastTap.current = null;
        h.current.onDrop(src, target);
        return;
      }
      const key = keyOf(src);
      const now = Date.now();
      const double = !!lastTap.current && lastTap.current.key === key && now - lastTap.current.at < DOUBLE_MS;
      lastTap.current = double ? null : { key, at: now };
      h.current.onTap(src, double);
    };
    const cancel = () => { stop(); setLive(null); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
  }

  /** Extra style for a card slot: dragged cards follow the finger above everything. */
  function dragStyle(id: number, base: CSSProperties): CSSProperties {
    if (!live || !live.ids.includes(id)) return base;
    const z = typeof base.zIndex === 'number' ? base.zIndex : 0;
    // transition: none — a slot transition (Hearts hand) made the card trail the finger.
    return { ...base, transform: `translate(${live.dx}px, ${live.dy}px)`, zIndex: 1000 + z, pointerEvents: 'none', transition: 'none' };
  }

  return { start, dragStyle, dragging: live !== null, draggingIds: live?.ids ?? [] };
}
