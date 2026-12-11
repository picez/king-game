import { describe, expect, it } from 'vitest';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import QuestsCard from './QuestsCard';
import { questsForDay, type QuestStatus } from '../../progress/quests';

const status = (day: string, progress = 0): QuestStatus[] =>
  questsForDay(day).map((q) => ({ ...q, progress: Math.min(q.n, progress), done: progress >= q.n }));

describe('QuestsCard (Stage 54)', () => {
  it('draws three quests with progress and XP', () => {
    const html = renderToStaticMarkup(h(QuestsCard, { quests: status('2026-12-15') }));
    expect(html.match(/class="quest"/g)?.length).toBe(3);
    expect(html).toContain('0/');
    expect(html).toMatch(/\+40 XP/);
    expect(html).toMatch(/\+100 XP/);
  });

  it('every quest of a whole year has a real text (no raw key, no unfilled slot)', () => {
    for (let d = 0; d < 366; d++) {
      const day = new Date(Date.UTC(2027, 0, 1) + d * 86_400_000).toISOString().slice(0, 10);
      const html = renderToStaticMarkup(h(QuestsCard, { quests: status(day) }));
      expect(html).not.toMatch(/quests\.|gameType\.|sol\.[a-z]|\{n\}|\{game\}/);
    }
  });

  it('all done → the card says so; nothing → nothing', () => {
    const html = renderToStaticMarkup(h(QuestsCard, { quests: status('2026-12-15', 99) }));
    expect(html).toContain('quests-card--done');
    expect(html.match(/quest quest--done/g)?.length).toBe(3);
    expect(renderToStaticMarkup(h(QuestsCard, { quests: [] }))).toBe('');
  });
});
