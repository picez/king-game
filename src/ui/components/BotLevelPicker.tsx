import { BOT_LEVELS, type BotLevel } from '../../games/botSearch';

interface Props {
  value: BotLevel;
  onChange: (level: BotLevel) => void;
  t: (key: string) => string;
}

const ICON: Record<BotLevel, string> = { easy: '🙂', normal: '🤖', hard: '🧠' };

/** Bot difficulty (Stage 46.0) — the same three-way picker in the local and host sheets. */
export default function BotLevelPicker({ value, onChange, t }: Props) {
  return (
    <div className="field bot-level-picker">
      <label className="field__label">🤖 {t('bots.level')}</label>
      <div className="segmented segmented--inline" role="group" aria-label={t('bots.level')}>
        {BOT_LEVELS.map((lv) => (
          <button key={lv} type="button"
            className={`segmented__tab ${value === lv ? 'segmented__tab--active' : ''}`}
            aria-pressed={value === lv}
            onClick={() => onChange(lv)}>
            {ICON[lv]} {t(`bots.${lv}`)}
          </button>
        ))}
      </div>
      <p className="durak-variant-desc">{t(`bots.${value}Hint`)}</p>
    </div>
  );
}
