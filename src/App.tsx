import { Suspense, lazy, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { OnlineIntent } from './hooks/useNetworkGame';
import type { ErrorCode } from './net/messages';
import type { GameType } from './games/catalog';
import { isUpdateRequired, onUpdateRequired } from './net/appVersion';
import UpdateRequired from './ui/UpdateRequired';
import StartMenu from './ui/StartMenu';
import { usePwa } from './pwa/usePwa';
import PwaBanners from './ui/components/PwaBanners';
import { closeFeedbackSheet, feedbackSheet, subscribeFeedbackSheet } from './ui/feedbackSheet';
import { loadCustomServer, resolveServerUrl } from './net/connection';
import { prefetchGameScreens, screenLoaders } from './gameScreens';
import ScreenLoadBoundary from './ui/components/ScreenLoadBoundary';
import CardTrailLayer from './ui/effects/CardTrail';
import { isNativeApp } from './platform/native';
import { setCrashScreen } from './platform/crashReports';
import { closeTopDomLayer, hasBackStep, installBackButton, runBackStep } from './platform/backButton';
import { useKeepAwake } from './platform/keepAwake';
import { startInAppUpdate, type InAppUpdate } from './platform/storeFeedback';
import { useI18n } from './i18n';

// Stage 44.2: each game screen is its own chunk (the menu no longer downloads all
// seven tables up front). `prefetchGameScreens` warms them after the menu is idle,
// so the service worker still has every game for offline play.
const LocalGame = lazy(screenLoaders.king);
const DurakLocalGame = lazy(screenLoaders.durak);
const DebercLocalGame = lazy(screenLoaders.deberc);
const TarneebLocalGame = lazy(screenLoaders.tarneeb);
const PreferansLocalGame = lazy(screenLoaders.preferans);
const FiftyOneLocalGame = lazy(screenLoaders.fiftyOne);
const PokerLocalGame = lazy(screenLoaders.poker);
const HeartsLocalGame = lazy(screenLoaders.hearts);
const OnlineGame = lazy(screenLoaders.online);
const FeedbackSheet = lazy(() => import('./ui/menu/FeedbackSheet'));
const SolitaireApp = lazy(screenLoaders.solitaire);

const ENV_WS_URL = (import.meta.env as Record<string, string | undefined>).VITE_WS_URL;

type Mode =
  | { kind: 'menu' }
  // Local play carries the chosen game (King unchanged; Durak = local prototype).
  // `practice` (Stage 42.5): opened from a tutorial — King's setup pre-fills bots.
  | { kind: 'local'; gameType: GameType; practice?: boolean }
  | { kind: 'online'; url: string; intent: OnlineIntent; signedIn: boolean }
  // The solitaire section (its own hub + game screen).
  | { kind: 'solitaire' };

export default function App() {
  const [mode, setMode] = useState<Mode>({ kind: 'menu' });
  // A join error carried back so the menu can highlight the offending field.
  const [joinError, setJoinError] = useState<ErrorCode | null>(null);
  // A friend-invite room code carried from an in-game "Join room" tap → the menu joins it once
  // (Stage 26.1). Changing the online intent alone can't re-target OnlineGame, so an invite while
  // in another room routes through the menu, which owns the name/server/join flow.
  const [inviteCode, setInviteCode] = useState<string | null>(null);
  // PWA install / update / offline surfaces (Stage 21.0) — rendered as a sibling of
  // every screen so the banners persist across menu/local/online without unmounting.
  const pwa = usePwa();
  const updateRequired = useSyncExternalStore(onUpdateRequired, isUpdateRequired);
  const toMenu = () => setMode({ kind: 'menu' });
  useEffect(() => { setCrashScreen(mode.kind); }, [mode.kind]);
  useEffect(() => prefetchGameScreens(), []);
  // A report written over a running game; leaving the game closes it.
  const report = useSyncExternalStore(subscribeFeedbackSheet, feedbackSheet);
  useEffect(() => { if (mode.kind === 'menu') closeFeedbackSheet(); }, [mode.kind]);
  const customServer = loadCustomServer();

  // Android back button (Stage 51.7): layer → in-app step → (root) confirm + exit. Never leaves a
  // live game: at an online/local table only an open layer is closed.
  const { t } = useI18n();
  const backRef = useRef({ mode, t });
  backRef.current = { mode, t };
  useEffect(() => {
    if (!isNativeApp()) return;
    return installBackButton({
      closeTopLayer: () => {
        if (feedbackSheet()) { closeFeedbackSheet(); return true; }
        return closeTopDomLayer();
      },
      atRoot: () => backRef.current.mode.kind === 'menu' && !hasBackStep(),
      goBack: () => {
        const m = backRef.current.mode;
        if (m.kind === 'menu') return runBackStep();
        if (m.kind === 'solitaire') { setMode({ kind: 'menu' }); return true; }
        return false;
      },
      confirmExit: () => window.confirm(backRef.current.t('app.exitConfirm')),
    });
  }, []);

  // Stage 52.4: Play flexible update — downloads quietly, then offers a restart on the menu only.
  const [updateReady, setUpdateReady] = useState(false);
  const inAppUpdate = useRef<InAppUpdate | null>(null);
  useEffect(() => {
    const u = startInAppUpdate(() => setUpdateReady(true));
    inAppUpdate.current = u;
    return () => { u.dispose(); inAppUpdate.current = null; };
  }, []);

  // Stage 52.2: the screen stays on at any game table (online, vs bots, solitaire).
  useKeepAwake(mode.kind !== 'menu');

  let content: ReactNode;
  if (mode.kind === 'local') {
    content = mode.gameType === 'durak' ? <DurakLocalGame onExit={toMenu} />
      : mode.gameType === 'deberc' ? <DebercLocalGame onExit={toMenu} />
        : mode.gameType === 'tarneeb' ? <TarneebLocalGame onExit={toMenu} />
          : mode.gameType === 'preferans' ? <PreferansLocalGame onExit={toMenu} />
            : mode.gameType === 'fifty-one' ? <FiftyOneLocalGame onExit={toMenu} />
              : mode.gameType === 'poker' ? <PokerLocalGame onExit={toMenu} />
                : mode.gameType === 'hearts' ? <HeartsLocalGame onExit={toMenu} />
                  : <LocalGame practice={mode.practice} />; // King
  } else if (mode.kind === 'solitaire') {
    content = <SolitaireApp onExit={toMenu} />;
  } else if (mode.kind === 'online') {
    content = (
      <OnlineGame
        url={mode.url}
        intent={mode.intent}
        signedIn={mode.signedIn}
        onExit={(err) => { setJoinError(err ?? null); setMode({ kind: 'menu' }); }}
        onJoinInvite={(code) => { setJoinError(null); setInviteCode(code); setMode({ kind: 'menu' }); }}
      />
    );
  } else {
    content = (
      <StartMenu
        initialError={joinError}
        initialInviteCode={inviteCode}
        onLocal={(gameType, opts) => setMode({ kind: 'local', gameType, practice: opts?.practice })}
        onSolitaire={() => setMode({ kind: 'solitaire' })}
        onOnline={(url, intent, signedIn) => {
          // Any online transition consumes a pending invite code (avoid re-joining on a later menu return).
          setJoinError(null); setInviteCode(null);
          setMode({ kind: 'online', url, intent, signedIn: !!signedIn });
        }}
      />
    );
  }

  if (updateRequired) return <UpdateRequired />;
  return (
    <>
      <ScreenLoadBoundary key={mode.kind === 'local' ? `l:${mode.gameType}` : mode.kind}>
        <Suspense fallback={<div className="screen-loading" role="status" aria-busy="true" />}>{content}</Suspense>
      </ScreenLoadBoundary>
      {report && mode.kind !== 'menu' && (
        <Suspense fallback={null}>
          <FeedbackSheet url={mode.kind === 'online' ? mode.url : resolveServerUrl(customServer, ENV_WS_URL)}
            customServer={customServer} online={mode.kind === 'online'} ctx={report} />
        </Suspense>
      )}
      {/* Install card is suppressed in a game; the thin update/offline strips stay. */}
      {updateReady && mode.kind === 'menu' && (
        <div className="pwa-strips" role="status" aria-live="polite">
          <div className="pwa-banner pwa-banner--update">
            <span className="pwa-banner__text"><span aria-hidden="true">🔄</span> {t('app.inAppUpdateReady')}</span>
            <button type="button" className="btn btn--small pwa-banner__action" onClick={() => void inAppUpdate.current?.restart()}>
              {t('app.inAppUpdateRestart')}
            </button>
          </div>
        </div>
      )}
      <PwaBanners pwa={pwa} inGame={mode.kind !== 'menu'} />
      {mode.kind !== 'menu' && <CardTrailLayer />}
    </>
  );
}
