import { useI18n } from '../../i18n';
import { openFeedbackSheet } from '../feedbackSheet';

/** ✍️ — write to the admins from inside a game (opens App's FeedbackSheet). */
export default function ReportButton({ game, className = '' }: { game: string; className?: string }) {
  const { t } = useI18n();
  return (
    <button type="button" className={`report-btn ${className}`.trim()} aria-label={t('feedback.title')} title={t('feedback.title')}
      onClick={() => openFeedbackSheet({ gameType: game, screen: 'game' })}>✍️</button>
  );
}
