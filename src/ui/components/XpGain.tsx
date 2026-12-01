import { useI18n } from '../../i18n';
import { fmt } from '../../progress/fmt';
import { useGain } from '../../progress/gain';
import { rewardsBetween } from '../../progress/levels';
import LevelBadge from './LevelBadge';
import { rewardText, XpBar } from './LevelPanel';

/** End screen: what this match gave. Renders nothing outside an online match with an account. */
export default function XpGain() {
  const { t } = useI18n();
  const gain = useGain();
  if (!gain) return null;
  const { award: a, level, from } = gain;
  const parts = [
    a.join > 0 ? fmt(t('level.part.join'), { n: a.join }) : null,
    a.result > 0 ? fmt(t(a.outcome === 'draw' ? 'level.part.draw' : 'level.part.win'), { n: a.result }) : null,
    a.minutes > 0 ? fmt(t('level.part.time'), { n: a.minutes }) : null,
    a.capped ? t('level.part.capped') : a.join === 0 ? t('level.part.short') : null,
  ].filter(Boolean);
  const opened = from === null ? [] : rewardsBetween(from, level.level);
  return (
    <section className="xp-gain" role="status">
      <div className="xp-gain__head">
        <LevelBadge level={level.level} size="lg" />
        <div className="xp-gain__text">
          <strong>{fmt(t('level.gain'), { n: a.xp })}</strong>
          {parts.length > 0 && <span className="xp-gain__parts">{parts.join(' · ')}</span>}
        </div>
      </div>
      <XpBar level={level} />
      {from !== null && (
        <p className="xp-gain__up">🎉 {fmt(t('level.up'), { n: level.level })}
          {opened.length > 0 && <span> {t('level.opened')}: {opened.map((r) => rewardText(r, t)).join(', ')}</span>}
        </p>
      )}
    </section>
  );
}
