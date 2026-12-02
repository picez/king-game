import type { ReactNode } from 'react';
import { useI18n } from '../../i18n';
import { fmt } from '../../progress/fmt';
import { levelRank, type PublicLevel } from '../../progress/levels';

/** The level as a small playing card: its rank climbs Two → Ace → Joker. */
export default function LevelBadge({ level, size = 'sm' }: { level: number; size?: 'sm' | 'lg' }) {
  const { t } = useI18n();
  const label = fmt(t('level.n'), { n: level });
  return (
    <span className={`lvl lvl--${size}`} title={label} aria-label={label} role="img">
      <span className="lvl__rank" aria-hidden="true">{levelRank(level)}</span>
      <span className="lvl__n" aria-hidden="true">{level}</span>
    </span>
  );
}

/** Wraps an avatar into the worn frame. */
export function LookFrame({ look, children }: { look?: PublicLevel | null; children: ReactNode }) {
  return look?.frame ? <span className={`look-frame look-frame--${look.frame}`}>{children}</span> : <>{children}</>;
}

/** A name with the worn colour, badge and level. */
export function LookName({ look, children }: { look?: PublicLevel | null; children: ReactNode }) {
  if (!look) return <>{children}</>;
  return (
    <>
      <span className={look.color ? `look-name look-name--${look.color}` : 'look-name'}>{children}</span>
      {look.badge && <span className="look-badge" aria-hidden="true">{look.badge}</span>}
      <LevelBadge level={look.level} />
      {look.title && <LookTitle id={look.title} />}
    </>
  );
}

/** The worn title (Stage 46.1) — a small chip after the level, in the lobby, lists and profile. */
export function LookTitle({ id }: { id: string }) {
  const { t } = useI18n();
  return <span className="look-title-chip">{t(`level.title.${id}`)}</span>;
}
