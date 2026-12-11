// Menu → «Завдання дня» (Stage 54): today's three quests with their progress.
// The server derives them (src/progress/quests.ts); this only draws them.

import { useI18n } from '../../i18n';
import { fmt } from '../../progress/fmt';
import type { QuestStatus } from '../../progress/quests';
import { isVariantKey, solitaireOf } from '../../solitaire/engine';

type T = ReturnType<typeof useI18n>['t'];

function gameLabel(q: QuestStatus, t: T): string {
  if (!q.game) return '';
  if (q.kind === 'solitaire') return isVariantKey(q.game) ? t(`sol.${solitaireOf(q.game)}.title`) : t('sol.title');
  return t(`gameType.${q.game}`);
}

export function questText(q: QuestStatus, t: T): string {
  const key = q.kind === 'daily' || q.kind === 'people' || q.kind === 'variety'
    ? q.kind
    : q.game ? `${q.kind}Game` : q.kind;
  const count = q.kind === 'variety' || (q.n > 1 && !q.game) ? 'many' : 'one';
  return fmt(t(`quests.${key}.${count}`), { n: q.n, game: gameLabel(q, t) });
}

export default function QuestsCard({ quests }: { quests: readonly QuestStatus[] }) {
  const { t } = useI18n();
  if (quests.length === 0) return null;
  const all = quests.every((q) => q.done);
  return (
    <section className={`quests-card${all ? ' quests-card--done' : ''}`} aria-label={t('quests.title')}>
      <div className="quests-card__head">
        <span className="quests-card__title">🎯 {t('quests.title')}</span>
        <span className="quests-card__sub">{all ? t('quests.allDone') : t('quests.sub')}</span>
      </div>
      <ul className="quests-card__list">
        {quests.map((q) => (
          <li key={q.id} className={`quest${q.done ? ' quest--done' : ''}`} data-quest={q.id}>
            <span className="quest__mark" aria-hidden="true">{q.done ? '✅' : '◻️'}</span>
            <span className="quest__body">
              <span className="quest__text">{questText(q, t)}</span>
              <span className="quest__track" role="progressbar" aria-valuemin={0} aria-valuemax={q.n} aria-valuenow={q.progress}>
                <span className="quest__fill" style={{ width: `${(q.progress / q.n) * 100}%` }} />
              </span>
            </span>
            <span className="quest__meta">
              <span className="quest__count">{q.progress}/{q.n}</span>
              <span className="quest__xp">+{q.xp} XP</span>
            </span>
          </li>
        ))}
      </ul>
      <p className="quests-card__hint">{t('quests.hint')}</p>
    </section>
  );
}
