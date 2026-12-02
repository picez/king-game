import { useState } from 'react';
import { useI18n } from '../../i18n';
import { DEFAULT_HEARTS_TARGET, HEARTS_TARGET_PRESETS } from '../../games/hearts/rules';
import { HeartsRulesList } from './HeartsHelp';

interface Props {
  onStart: (targetScore: number) => void;
  onExit: () => void;
}

/**
 * Local Hearts setup: the match target (50 / 100, default 100) for a 1-human + 3-bot
 * table. The bot level is the device preference chosen in the start menu. Mirrors
 * TarneebSetup.
 */
export default function HeartsSetup({ onStart, onExit }: Props) {
  const { t } = useI18n();
  const [showHelp, setShowHelp] = useState(false);
  const [targetScore, setTargetScore] = useState<number>(DEFAULT_HEARTS_TARGET);

  return (
    <div className="screen menu-screen hearts-setup">
      <header className="menu-header">
        <h1 className="menu-title">♥ {t('gameType.hearts')}</h1>
        <p className="menu-tagline">{t('heartsGame.setupTagline')}</p>
      </header>

      <div className="setup-card">
        <label className="field__label">🎯 {t('heartsGame.target')}</label>
        <div className="segmented segmented--inline hearts-target-picker" role="group" aria-label={t('heartsGame.target')}>
          {HEARTS_TARGET_PRESETS.map((v) => (
            <button key={v} type="button"
              className={`segmented__tab ${targetScore === v ? 'segmented__tab--active' : ''}`}
              aria-pressed={targetScore === v}
              onClick={() => setTargetScore(v)}>
              {v}
            </button>
          ))}
        </div>
        <p className="hearts-setup__hint">{t('heartsGame.targetHint')}</p>
        <p className="hearts-setup__hint">{t('tarneeb.botsHint')}</p>

        <button type="button" className="hearts-howto" aria-expanded={showHelp} onClick={() => setShowHelp((s) => !s)}>
          ❓ {t('tarneeb.howToPlay')} <span aria-hidden="true">{showHelp ? '▴' : '▾'}</span>
        </button>
        {showHelp && <HeartsRulesList />}

        <button type="button" className="btn btn--primary hearts-setup__start" onClick={() => onStart(targetScore)}>
          {t('tarneeb.start')}
        </button>
        <button type="button" className="btn btn--ghost" onClick={onExit}>{t('btn.backToMenu')}</button>
      </div>
    </div>
  );
}
