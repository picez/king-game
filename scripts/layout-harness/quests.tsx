// ---------------------------------------------------------------------------
// Daily quests harness (Stage 54): the menu card with a chosen day's quests.
//   day=YYYY-MM-DD   progress=0..3 (how far every quest has come)   lang=uk|en|de|ar
// ---------------------------------------------------------------------------
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../../src/App.css';
import '../../src/ui/components/appThemeStore';
import { LangProvider, preloadInitialLang } from '../../src/i18n';
import QuestsCard from '../../src/ui/components/QuestsCard';
import { questsForDay } from '../../src/progress/quests';

const q = new URLSearchParams(location.search);
const day = q.get('day') ?? '2026-12-15';
const progress = Number(q.get('progress') ?? 1);
const quests = questsForDay(day).map((x) => ({ ...x, progress: Math.min(x.n, progress), done: progress >= x.n }));

void preloadInitialLang().then(() => createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LangProvider>
      <div className="screen menu-screen">
        <div className="menu-main">
          <QuestsCard quests={quests} />
          <div className="action-tiles">
            <button className="tile tile--primary"><span className="tile__icon">📱</span><span className="tile__text"><span className="tile__title">Tile</span><span className="tile__sub">below the card</span></span></button>
          </div>
        </div>
      </div>
    </LangProvider>
  </StrictMode>,
));
