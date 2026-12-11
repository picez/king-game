// ---------------------------------------------------------------------------
// Daily quests harness (Stage 54): the menu card with a chosen day's quests.
//   day=YYYY-MM-DD   progress=0..3 (how far every quest has come)
//   view=season → the Stage 55 season panel with sample rows instead
// ---------------------------------------------------------------------------
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../../src/App.css';
import '../../src/ui/components/appThemeStore';
import { LangProvider, preloadInitialLang } from '../../src/i18n';
import QuestsCard from '../../src/ui/components/QuestsCard';
import { questsForDay } from '../../src/progress/quests';
import SeasonPanel from '../../src/ui/components/SeasonPanel';
import { parseSeasonBoard } from '../../src/progress/seasons';

const q = new URLSearchParams(location.search);
const day = q.get('day') ?? '2026-12-15';
const progress = Number(q.get('progress') ?? 1);
const quests = questsForDay(day).map((x) => ({ ...x, progress: Math.min(x.n, progress), done: progress >= x.n }));

void preloadInitialLang().then(() => createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LangProvider>
      <div className="screen menu-screen">
        <div className="menu-main">
          {q.get('view') === 'season'
            ? <div className="sheet"><SeasonPanel loading={false} result={{ state: 'ok', data: parseSeasonBoard({
              season: '2027-01', endsInMs: 12 * 86_400_000,
              board: ['Олена', 'Mahmoud', 'Тарас Шевченко-Довгопрізвищенко', 'Ali', 'Ira'].map((n, i) => ({ displayName: n, avatar: ['🦊', '🐯', '🦉', '🐻', '🐼'][i], points: 1200 - i * 170, self: i === 3, trophies: i === 0 ? 2 : 0 })),
              me: { rank: 4, points: 690 }, myTrophies: [{ season: '2026-12', place: 2 }],
              last: { season: '2026-12', podium: [{ displayName: 'Олена', avatar: '🦊', points: 2100 }, { displayName: 'Ali', avatar: '🐻', points: 1900 }, { displayName: 'Ira', avatar: '🐼', points: 1500 }] },
            })! }} /></div>
            : <QuestsCard quests={quests} />}
          <div className="action-tiles">
            <button className="tile tile--primary"><span className="tile__icon">📱</span><span className="tile__text"><span className="tile__title">Tile</span><span className="tile__sub">below the card</span></span></button>
          </div>
        </div>
      </div>
    </LangProvider>
  </StrictMode>,
));
