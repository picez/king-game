import { describe, expect, it } from 'vitest';
import { bestDropTarget, type Box } from './useCardDrag';

const box = (left: number, top: number, w = 50, h = 70): Box => ({ left, top, right: left + w, bottom: top + h });

describe('bestDropTarget (forgiving drop, player feedback 2026-11-27)', () => {
  const piles = [
    { id: 't0', box: box(0, 0, 50, 300) },
    { id: 't1', box: box(60, 0, 50, 300) },
    { id: 't2', box: box(120, 0, 50, 300) },
  ];

  it('picks the pile the card covers most, even when the pointer would be in the gap', () => {
    // Card spans x 70..120: 40px over t1, 0 over t2 (gap 110..120) — pointer at the right edge is in the gap.
    expect(bestDropTarget(box(70, 20), piles, null)).toBe('t1');
    // Mostly over t2.
    expect(bestDropTarget(box(105, 20), piles, null)).toBe('t2');
  });

  it('never returns the pile the card came from', () => {
    expect(bestDropTarget(box(40, 20), piles, 't1')).toBe('t0'); // 10px over t0, 30px over the source t1
    expect(bestDropTarget(box(60, 20), piles, 't1')).toBeNull();
  });

  it('ignores a tiny graze and empty space', () => {
    expect(bestDropTarget(box(500, 500), piles, null)).toBeNull();
    // 2px x 70px over t2 = 140 of 3500 (4%) — under the threshold.
    expect(bestDropTarget(box(168, 20, 50, 70), [{ id: 't2', box: box(120, 0, 50, 300) }], null)).toBeNull();
  });

  it('merges several elements of one pile (cards + base + zone) by the best single overlap', () => {
    const many = [...piles, { id: 'f0', box: box(200, 0) }, { id: 'f0', box: box(200, 0) }];
    expect(bestDropTarget(box(195, 5), many, null)).toBe('f0');
  });
});
