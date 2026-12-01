import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { closeFeedbackSheet, feedbackSheet, openFeedbackSheet, subscribeFeedbackSheet } from './feedbackSheet';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

describe('reporting a problem without leaving the game', () => {
  it('opens and closes with the game it was opened from', () => {
    const l = vi.fn();
    const off = subscribeFeedbackSheet(l);
    openFeedbackSheet({ gameType: 'durak', screen: 'game' });
    expect(feedbackSheet()).toEqual({ gameType: 'durak', screen: 'game' });
    closeFeedbackSheet();
    expect(feedbackSheet()).toBeNull();
    expect(l).toHaveBeenCalledTimes(2);
    off();
  });

  it('every game has the button: the shared title, and the solitaire bar', () => {
    expect(read('src/ui/components/GameInfoBar.tsx')).toMatch(/function GameTitle[\s\S]*<ReportButton/);
    expect(read('src/ui/GameScreen.tsx')).toContain('<GameTitle game="king"');
    for (const f of ['durak/Durak', 'deberc/Deberc', 'tarneeb/Tarneeb', 'preferans/Preferans', 'fiftyOne/FiftyOne', 'poker/Poker']) {
      expect(read(`src/ui/${f}GameScreen.tsx`)).toContain('<GameInfoBar');
    }
    expect(read('src/ui/solitaire/SolitaireGame.tsx')).toContain('<ReportButton');
    expect(read('src/App.tsx')).toContain('<FeedbackSheet');
  });
});
