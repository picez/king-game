import { describe, it, expect } from 'vitest';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SeatLooksProvider, SeatName, lookAvatar } from './seatLooks';
import type { PublicLevel } from '../../progress/levels';

const look: PublicLevel = { level: 30, frame: 'gold', color: 'sky', badge: '🔥', title: 'ace', avatar: '🦈' };

describe('looks at the table (Stage 46.1)', () => {
  it('outside a room the name renders exactly as before', () => {
    expect(renderToStaticMarkup(h(SeatName, { seat: 1 }, 'Ann'))).toBe('Ann');
  });
  it('a seat with a worn look gets the colour, badge and frame ring; others stay plain', () => {
    const html = renderToStaticMarkup(
      h(SeatLooksProvider, { looks: new Map([[1, look]]) },
        h(SeatName, { seat: 1 }, 'Ann'), '|', h(SeatName, { seat: 2 }, 'Bob')),
    );
    expect(html).toContain('seat-look--gold');
    expect(html).toContain('look-name--sky');
    expect(html).toContain('🔥');
    expect(html.split('|')[1]).toBe('Bob');
  });
  it('a level avatar wins over the free emoji', () => {
    expect(lookAvatar('🦊', look)).toBe('🦈');
    expect(lookAvatar('🦊', { ...look, avatar: null })).toBe('🦊');
    expect(lookAvatar('🦊', null)).toBe('🦊');
  });
});
