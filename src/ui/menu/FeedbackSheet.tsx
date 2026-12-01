// The feedback pane over a running game. The game stays mounted underneath, so nothing
// is left or lost — only the sheet closes.

import { useAccount } from '../../hooks/useAccount';
import { useEscToClose } from '../../hooks/useEscToClose';
import { useI18n } from '../../i18n';
import { loadSession } from '../../net/session';
import { closeFeedbackSheet, type FeedbackSheetContext } from '../feedbackSheet';
import FeedbackPane from './FeedbackPane';

interface Props { url: string; customServer: string | null; online: boolean; ctx: FeedbackSheetContext }

export default function FeedbackSheet({ url, customServer, online, ctx }: Props) {
  const { t } = useI18n();
  const account = useAccount(url, customServer);
  useEscToClose(closeFeedbackSheet);
  return (
    <div className="feedback-sheet" role="dialog" aria-modal="true" aria-label={t('feedback.title')}>
      <div className="feedback-sheet__box">
        {account.loading
          ? <p className="feedback-pane__note" role="status">…</p>
          : (
            <FeedbackPane base={account.base} hasSession={account.hasSession} onClose={closeFeedbackSheet}
              closeLabel={t('common.close')} screen={ctx.screen} gameType={ctx.gameType}
              initialRoom={online ? loadSession()?.roomCode : undefined} />
          )}
      </div>
    </div>
  );
}
