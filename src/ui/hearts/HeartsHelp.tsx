import { useI18n } from '../../i18n';
import { useEscToClose } from '../../hooks/useEscToClose';

/** The short Hearts rules — reused inline (setup) and inside the modal. Same keys as the help hub. */
export function HeartsRulesList() {
  const { t } = useI18n();
  return (
    <ul className="hearts-rules">
      <li>{t('help.hearts.players')}</li>
      <li>{t('help.hearts.deck')}</li>
      <li>{t('help.hearts.turns')}</li>
      <li>{t('help.hearts.scoring')}</li>
      <li>{t('help.hearts.goal')}</li>
      <li>{t('help.hearts.notes')}</li>
    </ul>
  );
}

/** In-game "How to play" modal for Hearts. Mirrors TarneebHelp. */
export default function HeartsHelp({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  useEscToClose(onClose);
  return (
    <div className="hearts-help-overlay" role="dialog" data-back-close aria-modal="true" aria-label={t('tarneeb.howToPlay')} onClick={onClose}>
      <div className="hearts-help" onClick={(e) => e.stopPropagation()}>
        <div className="hearts-help__head">
          <h2 className="hearts-help__title">{t('tarneeb.howToPlay')}</h2>
          <button type="button" className="btn btn--ghost hearts-help__x" onClick={onClose} aria-label={t('common.close')}>✕</button>
        </div>
        <HeartsRulesList />
        <button type="button" className="btn btn--primary hearts-help__ok" onClick={onClose} autoFocus>
          {t('tarneeb.gotIt')}
        </button>
      </div>
    </div>
  );
}
