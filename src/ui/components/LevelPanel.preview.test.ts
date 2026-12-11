import { describe, it, expect } from 'vitest';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import LevelPanel from './LevelPanel';
import { NO_LOOKS, levelProgress } from '../../progress/levels';

describe('level panel: previews (Stage 46.1)', () => {
  const html = renderToStaticMarkup(h(LevelPanel, {
    base: '', name: 'A', avatar: '🦊', onLooks: () => {},
    result: { state: 'ok', data: { ...levelProgress(0), today: 0, fromAchievements: 0, fromQuests: 0, quests: [], looks: NO_LOOKS, recent: [] } },
  }));
  it('every victory tune has a ▶ button, even at level 1 (locked looks can be heard)', () => {
    expect(html.match(/class="win-tune-btn"/g)?.length).toBe(4);
    expect(html).not.toMatch(/class="win-tune-btn"[^>]*disabled/);
  });
  it('the ▶ never sits inside the chip button (a tap must not equip the look)', () => {
    expect(html).not.toMatch(/<button[^>]*class="look-chip"[^>]*>(?:(?!<\/button>).)*<button/s);
  });
});
