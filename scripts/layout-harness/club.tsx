// Clubs harness (Stage 58): ?view=start | club — the real panels with canned data.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../../src/App.css';
import '../../src/ui/components/appThemeStore';
import { LangProvider, preloadInitialLang } from '../../src/i18n';
import { ClubStart, ClubView } from '../../src/ui/components/ClubPanel';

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
    {view === 'start'
      ? <ClubStart busy={false} error={null} board={board} onCreate={() => {}} onJoin={() => {}} />
      : <ClubView club={club} board={board} busy={false} onLeave={() => {}} onRemove={() => {}} />}
  </div></div></LangProvider></StrictMode>,
));
