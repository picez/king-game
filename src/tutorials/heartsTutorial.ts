// ---------------------------------------------------------------------------
// Hearts («Черві») scripted tutorial. 7 steps, ≤120 s. Pure deterministic scenes +
// i18n caption keys, following HEARTS_RULES.md: 4 players each for themselves, the
// 3-card pass (left / right / across / none), the 2♣ lead, the clean first trick,
// hearts not led until broken, the Q♠ = 13, shooting the moon, lowest total wins.
// No engine imports.
// ---------------------------------------------------------------------------

import type { Tutorial, TutorialCardFace, TutorialSeat, TutorialTrickCard } from './types';

const c = (id: string, suit: TutorialCardFace['suit'], rank: TutorialCardFace['rank']): TutorialCardFace =>
  ({ id, suit, rank });
const tc = (id: string, card: TutorialCardFace, extra: Partial<TutorialTrickCard> = {}): TutorialTrickCard =>
  ({ id, card, ...extra });

const YOU: TutorialSeat = { id: 's.me', pos: 'bottom', nameKey: 'tutorial.seat.you', isMe: true };
const LEFT: TutorialSeat = { id: 's.left', pos: 'left', nameKey: 'tutorial.seat.rival' };
const TOP: TutorialSeat = { id: 's.top', pos: 'top', nameKey: 'tutorial.seat.rival' };
const RIGHT: TutorialSeat = { id: 's.right', pos: 'right', nameKey: 'tutorial.seat.rival' };

export const heartsTutorial: Tutorial = {
  id: 'hearts',
  enabled: true,
  learnKey: 'tutorial.hearts.learn',
  steps: [
    {
      id: 'overview',
      titleKey: 'tutorial.hearts.overview.title',
      bodyKey: 'tutorial.hearts.overview.body',
      estimatedSeconds: 16,
      scene: {
        layout: 'hand-only',
        seats: [YOU, LEFT, TOP, RIGHT],
        chips: [
          { id: 'zone.solo', textKey: 'tutorial.chip.hearts.solo' },
          { id: 'zone.lowest', textKey: 'tutorial.chip.hearts.lowest', tone: 'good' },
        ],
      },
      highlight: [{ targetId: 'zone.lowest', pulse: true }],
    },
    {
      id: 'pass',
      titleKey: 'tutorial.hearts.pass.title',
      bodyKey: 'tutorial.hearts.pass.body',
      estimatedSeconds: 18,
      scene: {
        layout: 'hand-only',
        chips: [{ id: 'zone.dir', text: '← · → · ↕ · ✕', tone: 'gold' }],
        hand: [
          c('h.2c', 'clubs', '2'), c('h.9d', 'diamonds', '9'), c('h.qs', 'spades', 'Q'),
          c('h.ks', 'spades', 'K'), c('h.kh', 'hearts', 'K'), c('h.ah', 'hearts', 'A'),
        ],
      },
      highlight: [{ targetId: 'h.qs', pulse: true }, { targetId: 'h.kh' }, { targetId: 'h.ah' }, { targetId: 'zone.dir' }],
    },
    {
      id: 'lead',
      titleKey: 'tutorial.hearts.lead.title',
      bodyKey: 'tutorial.hearts.lead.body',
      estimatedSeconds: 15,
      scene: {
        layout: 'trick',
        seats: [YOU, LEFT, TOP, RIGHT],
        trick: [tc('t.lead', c('tl', 'clubs', '2'), { lead: true })],
        hand: [c('h.5c', 'clubs', '5'), c('h.jd', 'diamonds', 'J'), c('h.7s', 'spades', '7'), c('h.4h', 'hearts', '4')],
      },
      highlight: [{ targetId: 'tl', pulse: true }],
    },
    {
      id: 'firstTrick',
      titleKey: 'tutorial.hearts.firstTrick.title',
      bodyKey: 'tutorial.hearts.firstTrick.body',
      estimatedSeconds: 18,
      scene: {
        layout: 'trick',
        seats: [YOU, LEFT, TOP, RIGHT],
        trick: [
          tc('t.lead', c('tl', 'clubs', '2'), { lead: true }),
          tc('t.2', c('t2', 'clubs', '9')),
          tc('t.3', c('t3', 'clubs', 'K'), { winner: true }),
        ],
        hand: [c('h.qs', 'spades', 'Q'), c('h.9h', 'hearts', '9'), c('h.8d', 'diamonds', '8')],
      },
      highlight: [{ targetId: 'h.8d', pulse: true }],
    },
    {
      id: 'broken',
      titleKey: 'tutorial.hearts.broken.title',
      bodyKey: 'tutorial.hearts.broken.body',
      estimatedSeconds: 17,
      scene: {
        layout: 'hand-only',
        chips: [{ id: 'zone.intact', textKey: 'tutorial.chip.hearts.notBroken', tone: 'bad' }],
        hand: [c('h.3c', 'clubs', '3'), c('h.2h', 'hearts', '2'), c('h.6h', 'hearts', '6'), c('h.10h', 'hearts', '10')],
      },
      highlight: [{ targetId: 'h.3c', pulse: true }, { targetId: 'zone.intact' }],
    },
    {
      id: 'queen',
      titleKey: 'tutorial.hearts.queen.title',
      bodyKey: 'tutorial.hearts.queen.body',
      estimatedSeconds: 17,
      scene: {
        layout: 'trick',
        seats: [YOU, LEFT, TOP, RIGHT],
        chips: [{ id: 'zone.q13', text: 'Q♠ = 13', tone: 'gold' }],
        trick: [
          tc('t.lead', c('tl', 'diamonds', '5'), { lead: true }),
          tc('t.win', c('tw', 'diamonds', 'A'), { winner: true }),
        ],
        hand: [c('h.qs', 'spades', 'Q'), c('h.4c', 'clubs', '4'), c('h.7h', 'hearts', '7')],
      },
      highlight: [{ targetId: 'h.qs', pulse: true }, { targetId: 'tw' }],
    },
    {
      id: 'scoring',
      titleKey: 'tutorial.hearts.scoring.title',
      bodyKey: 'tutorial.hearts.scoring.body',
      estimatedSeconds: 18,
      scene: {
        layout: 'hand-only',
        chips: [
          { id: 'zone.heart', text: '♥ = 1', tone: 'bad' },
          { id: 'zone.queen', text: 'Q♠ = 13', tone: 'bad' },
          { id: 'zone.moon', textKey: 'tutorial.chip.hearts.moon', tone: 'gold' },
          { id: 'zone.target', text: '🎯 50 / 100' },
        ],
      },
      highlight: [{ targetId: 'zone.moon', pulse: true }],
    },
  ],
};
