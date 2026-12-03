import { useState } from 'react';
import { useI18n } from '../../i18n';
import type { Account } from '../../hooks/useAccount';

/**
 * Self-service account deletion (Stage 50; a Google Play / App Store requirement).
 * Two steps: a quiet link, then a warning with an explicit "delete for good" button.
 * The server refuses while the player is seated in an online room (`in_game`).
 */
export default function DeleteAccount({ account }: { account: Account }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<'in_game' | 'error' | null>(null);

  if (!account.signedIn) return null;

  const confirm = async () => {
    setBusy(true);
    setError(null);
    const r = await account.deleteAccount();
    setBusy(false);
    if (r === 'ok') setOpen(false);
    else setError(r);
  };

  if (!open) {
    return (
      <button type="button" className="btn btn--ghost btn--small delete-account__open" onClick={() => setOpen(true)}>
        {t('account.delete')}
      </button>
    );
  }

  return (
    <div className="delete-account" role="alertdialog" aria-labelledby="delete-account-title">
      <strong id="delete-account-title">{t('account.deleteTitle')}</strong>
      <p className="field__hint">{t('account.deleteWarning')}</p>
      {error && (
        <p className="delete-account__error" role="alert">
          {error === 'in_game' ? t('account.deleteInGame') : t('account.deleteError')}
        </p>
      )}
      <div className="delete-account__actions">
        <button type="button" className="btn btn--ghost btn--small" disabled={busy} onClick={() => { setOpen(false); setError(null); }}>
          {t('account.deleteCancel')}
        </button>
        <button type="button" className="btn btn--danger btn--small" disabled={busy} onClick={() => void confirm()}>
          {busy ? '…' : t('account.deleteConfirm')}
        </button>
      </div>
    </div>
  );
}
