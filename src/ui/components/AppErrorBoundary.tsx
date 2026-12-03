import { Component, type ReactNode } from 'react';
import { useI18n } from '../../i18n';
import { reportCrash } from '../../platform/crashReports';

function Fallback() {
  const { t } = useI18n();
  return (
    <div className="screen-loading" role="alert">
      <p>{t('app.crashTitle')}</p>
      <button type="button" className="btn" onClick={() => window.location.reload()}>{t('app.crashReload')}</button>
    </div>
  );
}

/** Stage 52.5: top-level boundary (app mode): reports the render error, shows a reload card. */
export default class AppErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(e: unknown) { reportCrash(e); }
  render() { return this.state.failed ? <Fallback /> : this.props.children; }
}
