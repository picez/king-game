// Stage 51.6 — blocking "update the app" screen (the server refused this build).
import { useI18n } from '../i18n';
import { nativePlugin } from '../platform/native';

const STORE_URL = 'https://play.google.com/store/apps/details?id=com.cardmajlis.app';

function openStore(): void {
  const browser = nativePlugin<{ open(o: { url: string }): Promise<void> }>('Browser');
  if (browser) void browser.open({ url: STORE_URL });
  else window.open(STORE_URL, '_blank', 'noopener');
}

export default function UpdateRequired() {
  const { t } = useI18n();
  return (
    <main className="screen-loading" role="alertdialog" aria-labelledby="update-title" style={{ padding: 24, textAlign: 'center' }}>
      <h1 id="update-title">{t('app.updateTitle')}</h1>
      <p>{t('app.updateBody')}</p>
      <button type="button" className="btn btn--primary" onClick={openStore}>{t('app.updateButton')}</button>
    </main>
  );
}
