// Profile → Level (Stage 45): progress, the looks to wear, the road of rewards.

import { WinEffectPreview, WinTunePreviewButton } from './WinLookPreview';
import { TrailPreview } from '../effects/CardTrail';
import { CardBackSwatch, FeltSwatch } from './LookPreview';
import { useState } from 'react';
import { useI18n } from '../../i18n';
import { fmt } from '../../progress/fmt';
import { solitaireOf, isVariantKey } from '../../solitaire/engine';
import { saveMyLooks, type LevelResult } from '../../progress/levelApi';
import {
  LEVEL_REWARDS, LOOK_SLOTS, REWARDS_TOP, XP, type LevelReward, type Looks, type LookSlot, type MyLevel, type RecentAward,
} from '../../progress/levels';
import LevelBadge, { LookFrame, LookName } from './LevelBadge';
import MyAvatar from './MyAvatar';

type T = ReturnType<typeof useI18n>['t'];

export function rewardText(r: Pick<LevelReward, 'slot' | 'id'>, t: T): string {
  return r.slot === 'badge' || r.slot === 'avatar' ? r.id : t(`level.${r.slot}.${r.id}`);
}

/** What a reward chip shows (Stage 46.1: swatches / previews for the newer slots). */
function LookChipVisual({ slot, id, text }: { slot: LookSlot; id: string; text: string }) {
  switch (slot) {
    case 'color': return <span className={`look-name look-name--${id}`} aria-hidden="true">{text}</span>;
    case 'frame': return <><span className={`look-dot look-frame--${id}`} aria-hidden="true" /><span aria-hidden="true">{text}</span></>;
    case 'badge': case 'avatar': return <span className="look-badge" aria-hidden="true">{text}</span>;
    case 'cardBack': return <><CardBackSwatch id={id} size={26} /><span aria-hidden="true">{text}</span></>;
    case 'felt': return <><FeltSwatch id={id} size={30} /><span aria-hidden="true">{text}</span></>;
    default: return <span aria-hidden="true">{text}</span>;
  }
}

/** A preview that plays on its own tap — kept OUTSIDE the chip so it never equips the look
 *  and still works for looks the level has not opened yet. */
function LookPreviewSide({ slot, id }: { slot: LookSlot; id: string }) {
  switch (slot) {
    case 'winTune': return <WinTunePreviewButton id={id} />;
    case 'winEffect': return <WinEffectPreview id={id} size={30} />;
    case 'trail': return <TrailPreview id={id} size={30} />;
    default: return null;
  }
}

export function XpBar({ level }: { level: MyLevel }) {
  const { t } = useI18n();
  const span = Math.max(1, level.nextAt - level.levelAt);
  const done = Math.min(span, Math.max(0, level.xp - level.levelAt));
  return (
    <div className="xp-bar">
      <div className="xp-bar__track" role="progressbar" aria-valuemin={0} aria-valuemax={span} aria-valuenow={done} aria-label={fmt(t('level.n'), { n: level.level })}>
        <span className="xp-bar__fill" style={{ width: `${(done / span) * 100}%` }} />
      </div>
      <span className="xp-bar__label">{fmt(t('level.toNext'), { have: done, need: span, next: level.level + 1 })}</span>
    </div>
  );
}

function gameName(a: RecentAward, t: T): string {
  return a.source === 'solitaire' ? (isVariantKey(a.game) ? t(`sol.${solitaireOf(a.game)}.title`) : t('sol.title')) : t(`gameType.${a.game}`);
}

interface Props {
  base: string;
  result: LevelResult | null;
  name: string;
  avatar: string;
  imageUrl?: string | null;
  onLooks: (l: Looks) => void;
}

export default function LevelPanel({ base, result, name, avatar, imageUrl, onLooks }: Props) {
  const { t } = useI18n();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!result) return <p className="field__hint">…</p>;
  if (result.state === 'unauthenticated') return <p className="field__hint">{t('level.signIn')}</p>;
  if (result.state !== 'ok') return <p className="field__hint">{t('level.unavailable')}</p>;
  const lv = result.data;
  const look = { level: lv.level, ...lv.looks };

  async function wear(slot: LookSlot, id: string | null) {
    if (busy) return;
    const before = lv.looks;
    const next = { ...before, [slot]: id };
    setBusy(true); setFailed(false);
    onLooks(next);
    if (!await saveMyLooks(base, next)) { onLooks(before); setFailed(true); }
    setBusy(false);
  }

  const road = LEVEL_REWARDS.filter((r) => r.level > lv.level);
  const roadLevels = [...new Set(road.map((r) => r.level))].slice(0, 5);

  return (
    <div className="level-panel">
      <div className="level-hero">
        <LookFrame look={look}><MyAvatar emoji={lv.looks.avatar ?? avatar} imageUrl={imageUrl} className="level-hero__avatar" /></LookFrame>
        <div className="level-hero__meta">
          <span className="level-hero__name"><LookName look={look}>{name}</LookName></span>
          <span className="field__hint">{fmt(t('level.total'), { n: lv.xp })}</span>
        </div>
        <LevelBadge level={lv.level} size="lg" />
      </div>
      <XpBar level={lv} />
      <p className="field__hint">{fmt(t('level.today'), { n: lv.today, cap: XP.cap.total })}
        {lv.fromAchievements > 0 && <> · {fmt(t('level.fromAchievements'), { n: lv.fromAchievements })}</>}
        {lv.fromQuests > 0 && <> · {fmt(t('level.fromQuests'), { n: lv.fromQuests })}</>}
        {lv.fromTournaments > 0 && <> · {fmt(t('level.fromTournaments'), { n: lv.fromTournaments })}</>}</p>

      <h4 className="level-panel__title">{t('level.looks')}</h4>
      {failed && <p className="level-panel__error" role="alert">{t('level.saveFailed')}</p>}
      {LOOK_SLOTS.map((slot) => (
        <fieldset key={slot} className="level-slot" aria-busy={busy}>
          <legend>{t(`level.slot.${slot}`)}</legend>
          <div className="level-slot__items">
            <button type="button" className="look-chip" aria-pressed={lv.looks[slot] === null} onClick={() => void wear(slot, null)}>{t('level.none')}</button>
            {LEVEL_REWARDS.filter((r) => r.slot === slot).map((r) => {
              const open = r.level <= lv.level;
              const text = rewardText(r, t);
              const chip = (
                <button key={r.id} type="button" className="look-chip" disabled={!open} aria-pressed={lv.looks[slot] === r.id}
                  aria-label={open ? text : `${text}, ${fmt(t('level.from'), { n: r.level })}`} onClick={() => void wear(slot, r.id)}>
                  <LookChipVisual slot={slot} id={r.id} text={text} />
                  {!open && <span className="look-chip__lock" aria-hidden="true">🔒 {r.level}</span>}
                </button>
              );
              const side = <LookPreviewSide slot={slot} id={r.id} />;
              if (slot === 'winTune' || slot === 'winEffect' || slot === 'trail') {
                // One pill: ▶ on the left, the name (equip) on the right — two sibling buttons,
                // so the play tap never equips and works while the tune is still locked.
                const on = lv.looks[slot] === r.id;
                return <span key={r.id} className={`look-chip look-chip--preview${on ? ' look-chip--on' : ''}${open ? '' : ' look-chip--locked'}`}>{side}{chip}</span>;
              }
              return chip;
            })}
          </div>
        </fieldset>
      ))}

      {roadLevels.length > 0 && (
        <>
          <h4 className="level-panel__title">{t('level.next')}</h4>
          <ul className="level-road">
            {roadLevels.map((l) => (
              <li key={l}><LevelBadge level={l} /> {road.filter((r) => r.level === l).map((r) => `${t(`level.slot.${r.slot}`)}: ${rewardText(r, t)}`).join(', ')}</li>
            ))}
          </ul>
        </>
      )}
      {lv.level >= REWARDS_TOP && <p className="field__hint">{t('level.allOpen')}</p>}

      {lv.recent.length > 0 && (
        <>
          <h4 className="level-panel__title">{t('level.recent')}</h4>
          <ul className="level-recent">
            {lv.recent.map((a, i) => (
              <li key={i}><span>{gameName(a, t)} · {t(`level.source.${a.source}`)}</span>
                <b>+{a.xp}{a.capped && <span title={t('level.part.capped')}> ⏳</span>}</b></li>
            ))}
          </ul>
        </>
      )}

      <details className="level-rules">
        <summary>{t('level.rules')}</summary>
        <ul>
          <li>{fmt(t('level.rule.people'), { join: XP.people.join, win: XP.people.win, max: XP.people.minutesMax })}</li>
          <li>{fmt(t('level.rule.bots'), { join: XP.bots.join, win: XP.bots.win, cap: XP.cap.bots })}</li>
          <li>{fmt(t('level.rule.solitaire'), { win: XP.solitaire.win, daily: XP.solitaire.win + XP.solitaire.daily, cap: XP.cap.solitaire })}</li>
          <li>{t('level.rule.achievements')}</li>
          <li>{fmt(t('level.rule.cap'), { cap: XP.cap.total })}</li>
          <li>{t('level.rule.none')}</li>
        </ul>
      </details>
    </div>
  );
}
