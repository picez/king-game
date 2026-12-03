import { StrictMode, lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import './App.css'
import App from './App'
import { LangProvider, preloadInitialLang } from './i18n'
import './ui/components/appThemeStore' // stamps <html data-app-theme> (Stage 42.0)
import './ui/components/feltStore' // stamps <html data-felt> + loads the level felts (Stage 46.1)

import { isAdminPath } from './net/admin'
import { isNativeApp, loadAppToken, nativePlugin } from './platform/native'
import { installAppFetch } from './platform/appFetch'
import { installInviteLinks } from './platform/inviteLinks'
import { installCrashReports } from './platform/crashReports'
import { installPush } from './platform/push'
import AppErrorBoundary from './ui/components/AppErrorBoundary'

// Admin panel (Stage 44.0) lives at /admin as its own lazy chunk + stylesheet.
const AdminApp = lazy(() => import('./admin/AdminApp'))

// App mode (Stage 51.4): bearer-token fetch; the stored token is loaded before first render.
// Incoming invite App Links (Stage 51.9) are captured from startup, before StartMenu mounts.
const appReady: Promise<unknown> = isNativeApp()
  ? (installAppFetch(), installCrashReports(), installInviteLinks(), installPush(), loadAppToken())
  : Promise.resolve();

void Promise.all([preloadInitialLang(), appReady]).then(() => {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      {!isNativeApp() && isAdminPath(window.location.pathname)
        ? <Suspense fallback={null}><AdminApp /></Suspense>
        : (
          <LangProvider>
            {isNativeApp() ? <AppErrorBoundary><App /></AppErrorBoundary> : <App />}
          </LangProvider>
        )}
    </StrictMode>,
  )
  // Stage 52.1: drop the native Midnight splash once the first frame is rendered (app mode only).
  if (isNativeApp()) {
    requestAnimationFrame(() => { void nativePlugin<{ hide(): Promise<void> }>('SplashScreen')?.hide(); })
  }
});

// The app-shell service worker is registered from the PWA hook (src/pwa/usePwa.ts,
// production only), which also wires the "update available" + offline UX. Registering
// there keeps a single source of truth for the SW lifecycle (no double register).
