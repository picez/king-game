import { describe, expect, it } from 'vitest';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { LangProvider } from '../../i18n';
import { TournamentCreate, TournamentList, TournamentPage } from './TournamentsPanel';
import { parseTournament, parseTournamentList, type TournamentView } from '../../tournament/api';

const wrap = (el: ReturnType<typeof h>) => renderToStaticMarkup(h(LangProvider, null, el));
const me = { name: 'A', avatar: '🦊', self: true, bot: false, absent: false };
const bot = { name: null, avatar: '🤖', self: false, bot: true, absent: false };
const base: TournamentView = {
  code: 'ABC234', game: 'durak', size: 4, visibility: 'public', status: 'open', owner: true, joined: true,
  players: [me], rounds: [], totalRounds: 2, champion: null, championXp: 0, myTable: null,
};
const noop = () => {};

describe('tournaments panel (Stage 59)', () => {
  it('open: code, empty seats and the start button for the owner', () => {
    const html = wrap(h(TournamentPage, { view: base, busy: false, onJoin: noop, onLeave: noop, onStart: noop, onPlay: noop }));
    expect(html).toContain('ABC234');
    expect(html.match(/tour-person--empty/g)).toHaveLength(3);
  });
  it('running: my table banner and the bracket', () => {
    const view: TournamentView = { ...base, status: 'running', myTable: { round: 0, status: 'waiting', deadlineInMs: 120000 },
      rounds: [{ tables: [{ seats: [me, bot], status: 'waiting', winner: null, byLot: false, mine: true }, { seats: [bot, bot], status: 'done', winner: 1, byLot: true, mine: false }] }] };
    const html = wrap(h(TournamentPage, { view, busy: false, onJoin: noop, onLeave: noop, onStart: noop, onPlay: noop }));
    expect(html).toContain('tour__mytable');
    expect(html).toContain('tour__table--mine');
    expect(html).toContain('tour-person--win');
  });
  it('create form and list render; parsers are defensive', () => {
    expect(wrap(h(TournamentCreate, { busy: false, onCreate: noop }))).toContain('segmented__tab--active');
    expect(wrap(h(TournamentList, { list: [], onOpen: noop }))).toContain('field__hint');
    expect(parseTournament({ tournament: { ...base, game: 'poker' } })).toBeNull();
    expect(parseTournament({ tournament: base })?.code).toBe('ABC234');
    expect(parseTournamentList({ tournaments: [{ code: 'ABC234', game: 'king', size: 16, players: 3, status: 'running' }, { code: 'x' }] })).toHaveLength(1);
  });
});
