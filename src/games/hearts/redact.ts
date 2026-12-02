// ---------------------------------------------------------------------------
// Hearts redaction. Pure: the state a viewer may see.
//   • own hand real; every other hand → face-down placeholders (count kept);
//   • pass picks: own real; another seat's picks → placeholders once chosen
//     (so everyone sees WHO has chosen, never WHAT); null while not chosen;
//   • received cards: own only; everyone else's → null;
//   • spectator (viewerSeat null) sees no hand, pick or received card.
// Tricks on the table, lastTrick, scores, hand history and telemetry are public.
// ---------------------------------------------------------------------------

import type { Card } from '../../models/types';
import type { HeartsState } from './types';

/** The same face-down placeholder every other game uses, so the client shows a back. */
const HIDDEN = { suit: 'spades', rank: '?', value: 0 } as unknown as Card;
const hide = (cards: Card[]): Card[] => cards.map(() => ({ ...HIDDEN }));

export function heartsRedactStateFor(state: HeartsState, viewerSeat: number | null): HeartsState {
  return {
    ...state,
    handsBySeat: state.handsBySeat.map((hand, seat) => (seat === viewerSeat ? hand : hide(hand))),
    passPicks: state.passPicks.map((p, seat) => (p == null ? null : seat === viewerSeat ? p : hide(p))),
    received: state.received.map((r, seat) => (seat === viewerSeat ? r : null)),
  };
}
