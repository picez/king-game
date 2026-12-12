// Clubs harness (Stage 58): ?view=start | club — the real panels with canned data.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../../src/App.css';
import '../../src/ui/components/appThemeStore';
import { LangProvider, preloadInitialLang } from '../../src/i18n';
import { ClubStart, ClubView } from '../../src/ui/components/ClubPanel';
import { TournamentCreate, TournamentPage } from '../../src/ui/components/TournamentsPanel';
import type { TournamentView } from '../../src/tournament/api';

const P = (name: string | null, avatar: string | null, o: Partial<{ self: boolean; bot: boolean; absent: boolean }> = {}) => ({ name, avatar, self: false, bot: false, absent: false, ...o });
const bot = P(null, '🤖', { bot: true });
const tour: TournamentView = {
  code: 'K7QW2M', game: 'durak', size: 8, visibility: 'club', status: 'running', owner: true, joined: true, players: [], totalRounds: 3,
  champion: null, championXp: 0, myTable: { round: 1, status: 'waiting', deadlineInMs: 240000 },
  rounds: [
    { tables: [
      { seats: [P('Оля', '🦊', { self: true }), bot], status: 'done', winner: 0, byLot: false, mine: false },
      { seats: [P('Тарас', '🐻'), P('Ірина', '🌸')], status: 'done', winner: 1, byLot: false, mine: false },
      { seats: [bot, bot], status: 'done', winner: 0, byLot: true, mine: false },
      { seats: [P('Максим', null, { bot: true, absent: true }), bot], status: 'done', winner: 1, byLot: true, mine: false },
    ] },
    { tables: [
      { seats: [P('Оля', '🦊', { self: true }), P('Ірина', '🌸')], status: 'waiting', winner: null, byLot: false, mine: true },
      { seats: [bot, bot], status: 'done', winner: 0, byLot: true, mine: false },
    ] },
  ],
};

const board = [
  { name: 'Нічні королі', emblem: '🌙', members: 12, points: 4820, mine: false },
  { name: 'Караван', emblem: '🐪', members: 7, points: 3110, mine: true },
  { name: 'Shams', emblem: '⭐', members: 4, points: 990, mine: false },
];
const club = { name: 'Караван', emblem: '🐪', code: 'K7QW2M', owner: true, points: 3110, rank: 2, members: [
  { userId: 'a', displayName: 'Оля', avatar: '🦊', owner: true, online: true, points: 1800, self: true },
  { userId: 'b', displayName: 'Тарас', avatar: '🐻', owner: false, online: false, points: 1310, self: false },
  { userId: 'c', displayName: null, avatar: null, owner: false, online: true, points: 0, self: false },
] };
const view = new URLSearchParams(location.search).get('view') ?? 'club';
void preloadInitialLang().then(() => createRoot(document.getElementById('root')!).render(
  <StrictMode><LangProvider><div className="screen" style={{ padding: 16 }}><div className="drawer__panel">
    {view === 'tour' ? <TournamentPage view={tour} busy={false} onJoin={() => {}} onLeave={() => {}} onStart={() => {}} onPlay={() => {}} />
      : view === 'tourNew' ? <TournamentCreate busy={false} onCreate={() => {}} />
      : view === 'start'
      ? <ClubStart busy={false} error={null} board={board} onCreate={() => {}} onJoin={() => {}} />
      : <ClubView club={club} board={board} busy={false} onLeave={() => {}} onRemove={() => {}} />}
  </div></div></LangProvider></StrictMode>,
));
