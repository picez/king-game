// ---------------------------------------------------------------------------
// Admin watch (Stage 48) — turns ANY game's full server state into one table model:
// every seat's hand (and other per-seat cards: прикуп, passed/received cards…), the
// piles (deck, discard, board, talon…), the trick in play, Durak's attack/defence pairs,
// 51's melds, the per-seat numbers (scores, tricks, chips…) and the remaining facts.
//
// GENERIC on purpose: it reads the state's shape (cards = objects with suit+rank),
// so all 8 games — and the next one — need no adapter. Whatever it does not recognise
// is still in the raw JSON block of the watch screen. Pure: unit-tested.
// ---------------------------------------------------------------------------

import type { AdminWatchMove, AdminWatchSeat } from '../net/admin';

export interface WCard { suit: string | null; rank: string | null; joker?: boolean; id?: string }
export interface WCardRow { label: string; cards: WCard[] }
export interface WNumber { label: string; value: string }
export interface WSeat extends AdminWatchSeat {
  acting: boolean;
  hand: WCard[] | null;
  extras: WCardRow[];
  numbers: WNumber[];
}
export interface WTrick { label: string; plays: { seat: number | null; card: WCard }[] }
export interface WatchModel {
  seats: WSeat[];
  piles: WCardRow[];
  tricks: WTrick[];
  pairs: { attack: WCard; defense: WCard | null }[];
  melds: { label: string; owner: number | null; cards: WCard[] }[];
  facts: WNumber[];
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
export function isCard(v: unknown): v is WCard {
  return isObj(v) && 'suit' in v && 'rank' in v;
}
const isCardArr = (v: unknown): v is WCard[] => Array.isArray(v) && v.every(isCard);
const isPrim = (v: unknown) => v === null || ['string', 'number', 'boolean'].includes(typeof v);

const SUIT: Record<string, string> = { spades: '♠', hearts: '♥', diamonds: '♦', clubs: '♣' };
export function cardText(c: WCard): string {
  if (c.joker || (!c.suit && !c.rank)) return c.joker ? '🃏' : '?';
  if (c.rank === '?') return '?';
  return `${c.rank ?? '?'}${SUIT[c.suit ?? ''] ?? '?'}`;
}
export const isRed = (c: WCard) => c.suit === 'hearts' || c.suit === 'diamonds';

/** Keys never worth a row: identity/plumbing, or private bot telemetry. */
const SKIP = new Set(['gameType', 'playerNames', 'playerTypes', 'telemetry', 'turnHasPassed', 'id', 'name', 'type', 'avatar', 'seatIndex']);
const HAND_KEYS = ['handsBySeat', 'holeCardsBySeat'];
/** An EMPTY array is only a card pile when its name says so (else it is e.g. `winnerIds`). */
const CARDY = /pile|deck|discard|board|talon|kitty|stock|burn|prykup|cards|hand|won|collected|received|pass|trick/i;
const cardRow = (v: unknown, label: string): v is WCard[] => isCardArr(v) && (v.length > 0 || CARDY.test(label));
const PLAYER_KEY = /^player-([0-9]+)$/;

function seatOfPlay(p: Obj): number | null {
  for (const k of ['seat', 'seatIndex', 'playerIndex', 'playerIdx']) if (typeof p[k] === 'number') return p[k] as number;
  if (typeof p.playerId === 'string') { const n = Number(p.playerId.split('-')[1]); return Number.isFinite(n) ? n : null; }
  return null;
}

function fmt(v: unknown): string {
  if (v === null || v === undefined) return '—';
  if (typeof v === 'boolean') return v ? '✓' : '✗';
  if (isCard(v)) return cardText(v);
  return String(v);
}

/** Build the table model from the watch payload. `seats` are the room's player seats. */
export function buildWatchModel(state: unknown, seats: AdminWatchSeat[], actingSeat: number | null): WatchModel {
  const n = seats.length;
  const out: WatchModel = {
    seats: seats.map((s) => ({ ...s, acting: s.seat === actingSeat, hand: null, extras: [], numbers: [] })),
    piles: [], tricks: [], pairs: [], melds: [], facts: [],
  };
  if (!isObj(state)) return out;
  const bySeat = (i: number) => out.seats.find((s) => s.seat === i);

  const walk = (o: Obj, prefix: string, depth: number) => {
    for (const [key, v] of Object.entries(o)) {
      if (SKIP.has(key) || v === undefined) continue;
      const label = prefix ? `${prefix}.${key}` : key;
      // per-seat hands
      if (HAND_KEYS.includes(key) && Array.isArray(v) && v.every((h) => isCardArr(h))) {
        v.forEach((h, i) => { const s = bySeat(i); if (s) s.hand = h as WCard[]; });
        continue;
      }
      // players[] (King, Durak, Deberc): hand + per-seat fields
      if (key === 'players' && Array.isArray(v) && v.every(isObj)) {
        (v as Obj[]).forEach((p, i) => {
          const s = bySeat(typeof p.seatIndex === 'number' ? p.seatIndex : i);
          if (!s) return;
          for (const [pk, pv] of Object.entries(p)) {
            if (SKIP.has(pk)) continue;
            if (pk === 'hand' && isCardArr(pv)) s.hand = pv;
            else if (cardRow(pv, pk)) s.extras.push({ label: pk, cards: pv });
            else if (isPrim(pv)) s.numbers.push({ label: pk, value: fmt(pv) });
          }
        });
        continue;
      }
      if (isCard(v)) { out.piles.push({ label, cards: [v] }); continue; }
      if (isCardArr(v)) { if (cardRow(v, label)) out.piles.push({ label, cards: v }); continue; }
      // { 'player-0': …, 'player-1': … } (King's scores / collected cards) → per seat
      if (isObj(v) && Object.keys(v).length && Object.keys(v).every((k) => PLAYER_KEY.test(k))) {
        for (const [pk, pv] of Object.entries(v)) {
          const s = bySeat(Number(PLAYER_KEY.exec(pk)![1]));
          if (!s) continue;
          if (cardRow(pv, key)) s.extras.push({ label, cards: pv });
          else if (isPrim(pv)) s.numbers.push({ label, value: fmt(pv) });
          else if (isObj(pv)) {
            for (const [k2, v2] of Object.entries(pv)) {
              if (k2 === 'playerId') continue;
              if (cardRow(v2, k2)) s.extras.push({ label: `${label}.${k2}`, cards: v2 });
              else if (isPrim(v2)) s.numbers.push({ label: `${label}.${k2}`, value: fmt(v2) });
              else if (Array.isArray(v2) && v2.every((x) => typeof x === 'number')) s.numbers.push({ label: `${label}.${k2}`, value: v2.join(' ') });
            }
          }
        }
        continue;
      }
      if (Array.isArray(v) && v.length === n && n > 0) {
        if (v.every((x) => x === null || isCardArr(x))) {
          v.forEach((x, i) => { const s = bySeat(i); if (s && x) s.extras.push({ label, cards: x as WCard[] }); });
          continue;
        }
        if (v.every(isPrim)) {
          v.forEach((x, i) => { const s = bySeat(i); if (s) s.numbers.push({ label, value: fmt(x) }); });
          continue;
        }
      }
      // a trick: { plays: [{ seat|playerId, card }] }
      if (isObj(v) && Array.isArray(v.plays) && v.plays.every((p) => isObj(p) && isCard(p.card))) {
        out.tricks.push({ label, plays: (v.plays as Obj[]).map((p) => ({ seat: seatOfPlay(p), card: p.card as WCard })) });
        continue;
      }
      // Durak's table: [{ attack, defense }]
      if (Array.isArray(v) && v.length && v.every((x) => isObj(x) && isCard(x.attack))) {
        for (const x of v as Obj[]) out.pairs.push({ attack: x.attack as WCard, defense: isCard(x.defense) ? x.defense : null });
        continue;
      }
      // melds: [{ cards: Card[], owner? }]
      if (Array.isArray(v) && v.length && v.every((x) => isObj(x) && isCardArr(x.cards))) {
        for (const x of v as Obj[]) {
          const owner = [x.ownerSeat, x.owner, x.seat].find((k) => typeof k === 'number') as number | undefined;
          out.melds.push({ label, owner: owner ?? null, cards: x.cards as WCard[] });
        }
        continue;
      }
      if (isPrim(v)) { out.facts.push({ label, value: fmt(v) }); continue; }
      // a small record of numbers (scoresByTeam…)
      if (isObj(v) && Object.values(v).length && Object.values(v).every((x) => typeof x === 'number')) {
        out.facts.push({ label, value: Object.entries(v).map(([k, x]) => `${k}: ${x}`).join(', ') });
        continue;
      }
      if (isObj(v) && depth < 2) walk(v, label, depth + 1); // e.g. King's currentRound
    }
  };
  walk(state, '', 0);
  return out;
}

/** Total cards held in hands — a jump up between two polls means a new deal. */
export function cardsInHands(m: WatchModel): number {
  return m.seats.reduce((t, s) => t + (s.hand?.length ?? 0), 0);
}

/** One line of the move log, e.g. "Оля: PLAY_CARD 7♥". */
export function moveText(mv: AdminWatchMove, seatName: (seat: number) => string): string {
  const who = mv.seat === null ? '🃏 Сервер' : `${mv.by === 'ai' ? '🤖 ' : ''}${seatName(mv.seat)}`;
  const a = isObj(mv.action) ? mv.action : {};
  const type = typeof a.type === 'string' ? a.type : '?';
  const parts: string[] = [];
  for (const [k, v] of Object.entries(a)) {
    if (k === 'type') continue;
    if (isCard(v)) parts.push(cardText(v));
    else if (isCardArr(v)) parts.push(v.map(cardText).join(' '));
    else if (Array.isArray(v) && v.every(isCardArr)) parts.push(v.map((g) => `[${g.map(cardText).join(' ')}]`).join(' '));
    else if (isPrim(v)) parts.push(`${k}=${fmt(v)}`);
    else if (isObj(v)) parts.push(`${k}=${JSON.stringify(v)}`);
  }
  return `${who}: ${type}${parts.length ? ` ${parts.join(' ')}` : ''}`;
}
