import { useEffect, useRef, useState } from 'react';
import { useI18n, LanguageSelector } from '../../i18n';
import { AVATARS, sanitizeAvatar } from '../../core/avatars';
import { saveNickname, saveAvatar, saveDefaultTimer, saveCardStyle, saveMotionPreference, saveFavoriteGame, saveCardFaceTheme, saveAppTheme } from '../../net/prefs';
import { APP_THEMES, type AppTheme } from '../components/appTheme';
import { useAppTheme, setAppTheme } from '../components/appThemeStore';
import { saveCustomAvatar, clearCustomAvatar, AVATAR_ACCEPT_ATTR } from '../../net/customAvatar';
import type { AvatarUploadError } from '../../net/avatarApi';
import { saveCustomServer, clearCustomServer } from '../../net/connection';
import { formatAccountDiagnostics } from '../../net/accountDiagnostics';
import { defaultServerUrl, isInsecureWsOnSecurePage } from '../../net/online';
import { processAvatarImage } from '../components/customAvatarImage';
import { useCustomAvatar, setCustomAvatar } from '../components/customAvatarStore';
import MyAvatar from '../components/MyAvatar';
import GameIcon from '../components/GameIcon';
import type { Account } from '../../hooks/useAccount';
import SelectMenu from '../components/SelectMenu';
import DeleteAccount from './DeleteAccount';
import {
  CARD_BACK_CHOICES, cardBackUrl, cardBackWebpUrl, cardBackToSetting, resolveCardBack, type CardBackChoice,
} from '../components/cardArt';
import { useCardBackChoice, setCardBackStyle } from '../components/cardBackStore';
import { CARD_FACE_THEMES, type CardFaceTheme } from '../components/cardFaceTheme';
import { useCardFaceTheme, setCardFaceTheme } from '../components/cardFaceStore';
import { ANIMATION_PREFERENCES, type AnimationPreference } from '../components/motionPref';
import { useMotionPreference, setMotionPreference } from '../components/motionPreferenceStore';
import { SOUND_PREFERENCES, type SoundPreference } from '../../audio/soundPreference';
import { useSoundPreference, setSoundPreference } from '../../audio/soundPreferenceStore';
import { playSound } from '../../audio/soundEngine';
import { type GameType } from '../../games/catalog';
import { SUPPORTED_FAVORITE_GAMES, sanitizeFavoriteGame, type FavoriteGame } from '../../net/userSettings';
import { gameIconSrc } from '../../visual/visualAssets';
import { isNativeApp, nativePlugin, SERVER_HTTP } from '../../platform/native';
import { pushAvailable, pushPreference, setPushEnabled, type PushPreference } from '../../platform/push';

const TIMER_OPTIONS = [0, 30, 60, 90] as const;
/** Emoji fallback per favorite-able game (used if the emblem PNG 404s). */
const GAME_EMOJI: Record<FavoriteGame, string> = { king: '👑', durak: '🃏', deberc: '🎴', tarneeb: '♠️', preferans: '🎩', 'fifty-one': '🀄', poker: '♠️', hearts: '♥️' };

/** i18n label key per card-back style. */
const APP_THEME_LABEL_KEY: Record<AppTheme, string> = {
  midnight: 'profile.themeMidnight',
  classic: 'profile.themeClassic',
};

const CARD_BACK_LABEL_KEY: Record<CardBackChoice, string> = {
  auto: 'profile.cardBackAuto',
  green: 'profile.cardBackClassic',
  red: 'profile.cardBackRed',
  blue: 'profile.cardBackBlue',
  dark: 'profile.cardBackDark',
};

/** i18n label key per card-face theme. */
const CARD_FACE_LABEL_KEY: Record<CardFaceTheme, string> = {
  classic: 'profile.cardFacesClassic',
  clean: 'profile.cardFacesClean',
};

/** i18n key for each animation option's label. */
const ANIMATION_LABEL_KEY: Record<AnimationPreference, string> = {
  system: 'profile.animationSystem',
  full: 'profile.animationFull',
  reduced: 'profile.animationReduced',
  off: 'profile.animationOff',
};

/** i18n key for each sound option's label. */
const SOUND_LABEL_KEY: Record<SoundPreference, string> = {
  off: 'profile.soundOff',
  subtle: 'profile.soundSubtle',
  full: 'profile.soundFull',
};

interface Props {
  account: Account;
  name: string;
  onName: (v: string) => void;
  avatar: string;
  onAvatar: (v: string) => void;
  defaultTimer: number;
  onDefaultTimer: (v: number) => void;
  favoriteGame: GameType;
  onFavoriteGame: (v: GameType) => void;
  /** Custom server URL (null = default server); Stage 14.2 connection setting. */
  customServer: string | null;
  onCustomServer: (v: string | null) => void;
}

/**
 * Profile settings sheet (Stage 7.1): nickname, avatar, LANGUAGE selector, and
 * the King default timer. This is the ONLY place the language selector lives.
 * It writes through to the server when signed in (else local-only), and offers
 * "Save progress" for a guest who hasn't created a session yet. Sign-in/out is
 * NOT here — that lives in the top AccountBar.
 */
export default function ProfilePanel({
  account, name, onName, avatar, onAvatar, defaultTimer, onDefaultTimer, favoriteGame, onFavoriteGame,
  customServer, onCustomServer,
}: Props) {
  const { t, lang } = useI18n();
  const firstLang = useRef(true);
  const cardBack = useCardBackChoice();
  const cardFace = useCardFaceTheme();
  const appTheme = useAppTheme();
  const animation = useMotionPreference();
  const sound = useSoundPreference();
  // Local-only custom avatar (Stage 14.1): NEVER uploaded/synced/put on the wire.
  const customAvatar = useCustomAvatar();
  const avatarFileRef = useRef<HTMLInputElement>(null);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  // Stage 52.7: app-only notifications toggle (null = never asked → shown as off).
  const [push, setPush] = useState<PushPreference | 'denied' | null>(() => pushPreference());
  const [pushBusy, setPushBusy] = useState(false);
  // Server-SYNCED avatar (Stage 17.2): signed-in only, uploaded via the dedicated
  // multipart endpoint (NOT settings). Its own busy/error state so the two avatar
  // paths (synced vs this-device) never share UI state.
  const syncedFileRef = useRef<HTMLInputElement>(null);
  const [syncedBusy, setSyncedBusy] = useState(false);
  // Which phase the busy button reflects: client compression, then the upload.
  const [syncedPhase, setSyncedPhase] = useState<'preparing' | 'uploading' | null>(null);
  const [syncedError, setSyncedError] = useState<string | null>(null);
  // The raw error code (e.g. server_timeout / unavailable) shown in small text so a stuck
  // user can report the exact reason without guessing. Safe: an enum, never a secret.
  const [syncedErrorCode, setSyncedErrorCode] = useState<AvatarUploadError | null>(null);
  // Connection setting (Stage 14.2): default vs custom server, device-local.
  const [serverMode, setServerMode] = useState<'default' | 'custom'>(customServer ? 'custom' : 'default');
  const [serverDraft, setServerDraft] = useState(customServer ?? '');
  const [serverError, setServerError] = useState<string | null>(null);
  // "Copy diagnostics" transient confirmation (connection recovery block).
  const [diagCopied, setDiagCopied] = useState(false);

  // The LanguageSelector persists the language locally; mirror it to the server.
  useEffect(() => {
    if (firstLang.current) { firstLang.current = false; return; }
    account.pushLang(lang);
  }, [lang]); // eslint-disable-line react-hooks/exhaustive-deps

  function changeName(v: string) { onName(v); saveNickname(v); account.pushName(v); }
  function changeAvatar(v: string) { onAvatar(v); saveAvatar(v); account.pushAvatar(v); }

  // Custom avatar: re-encode the picked image (canvas) to a small local data URL,
  // store it LOCALLY only, and update the "me" surfaces. The emoji `avatar` above
  // is untouched — it stays the server-safe identity everyone else sees online.
  async function onPickAvatar(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ''; // allow re-picking the same file
    if (!file) return;
    setAvatarError(null);
    try {
      const dataUrl = await processAvatarImage(file);
      if (!saveCustomAvatar(dataUrl)) throw new Error('too_large');
      setCustomAvatar(dataUrl);
    } catch (err) {
      const code = err instanceof Error ? err.message : 'decode_failed';
      setAvatarError(code === 'unsupported' ? t('avatar.errType')
        : code === 'too_large' ? t('avatar.errSize')
          : t('avatar.errFailed'));
    }
  }
  function removeCustomAvatar() {
    clearCustomAvatar(); setCustomAvatar(null); setAvatarError(null);
  }

  // Synced avatar: upload the picked file to the server (multipart), then the
  // account re-hydrates so the preview + AccountBar pick up the new URL. Guests
  // never reach here (the control is signed-in only). No image bytes on the WS.
  const syncedErrorMsg = (e: AvatarUploadError): string => {
    switch (e) {
      case 'unsupported_type': return t('avatar.errType');
      case 'too_large': return t('avatar.errSize');
      case 'rate_limited': return t('avatar.errRate');
      case 'unavailable': return t('avatar.errUnavailable');
      case 'timeout': return t('avatar.errTimeout');
      case 'server_timeout': return t('avatar.errServerTimeout');
      case 'compress_failed': return t('avatar.errCompress');
      case 'compress_too_large': return t('avatar.errCompressTooLarge');
      case 'network': return t('avatar.errNetwork');
      case 'unauthenticated': case 'forbidden': return t('avatar.errSignIn');
      default: return t('avatar.errFailed');
    }
  };
  async function onPickSynced(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setSyncedError(null); setSyncedErrorCode(null); setSyncedPhase('preparing'); setSyncedBusy(true);
    try {
      const res = await account.uploadAvatarImage(file, () => setSyncedPhase('uploading'));
      if (!res.ok) { setSyncedError(syncedErrorMsg(res.error)); setSyncedErrorCode(res.error); }
    } finally {
      setSyncedBusy(false); setSyncedPhase(null);
    }
  }
  async function removeSyncedAvatar() {
    setSyncedError(null); setSyncedErrorCode(null); setSyncedBusy(true);
    try { await account.removeAvatarImage(); } finally { setSyncedBusy(false); }
  }

  // Connection: switching to "Custom" reveals the input (prefilled with the default
  // as a starting point); switching to "Default" immediately resets to the default.
  function switchServerMode(mode: 'default' | 'custom') {
    setServerMode(mode);
    setServerError(null);
    if (mode === 'default') {
      clearCustomServer(); onCustomServer(null); setServerDraft('');
    } else if (!serverDraft.trim()) {
      setServerDraft(customServer ?? defaultServerUrl(undefined, undefined));
    }
  }
  // Validate + persist the custom URL locally (never synced). Invalid → inline error.
  function applyCustomServer() {
    const saved = saveCustomServer(serverDraft);
    if (!saved) { setServerError(t('conn.invalid')); return; }
    onCustomServer(saved); setServerDraft(saved); setServerError(null);
  }
  function resetToDefaultServer() { switchServerMode('default'); }
  // Copy the DEBUG-SAFE diagnostics (mode / origin / status / code — no secrets) so a
  // stuck user can paste it into a bug report. Falls back silently if clipboard is off.
  async function copyDiagnostics() {
    try {
      await navigator.clipboard?.writeText(formatAccountDiagnostics(account.diagnostics));
      setDiagCopied(true);
      setTimeout(() => setDiagCopied(false), 2000);
    } catch { /* clipboard blocked — the lines are already visible on screen */ }
  }
  function changeTimer(v: number) { onDefaultTimer(v); saveDefaultTimer(v); account.pushTimer(v); }
  // Card back is a local visual pref applied immediately (store + <html> attr),
  // persisted locally, and mirrored to the server profile when signed in.
  function changeAppTheme(v: AppTheme) {
    setAppTheme(v); saveAppTheme(v);
  }
  function changeCardBack(v: CardBackChoice) {
    setCardBackStyle(v); saveCardStyle(v); account.pushCardStyle(cardBackToSetting(v));
  }
  const cardBackLabel = (s: CardBackChoice) => t(CARD_BACK_LABEL_KEY[s]);
  // Card face theme is a local, CSS-only visual pref (store + <html data-card-faces>),
  // persisted locally + mirrored to the server profile when signed in.
  function changeCardFace(v: CardFaceTheme) {
    setCardFaceTheme(v); saveCardFaceTheme(v); account.pushCardFaceTheme(v);
  }
  const cardFaceLabel = (th: CardFaceTheme) => t(CARD_FACE_LABEL_KEY[th]);
  // Animation intensity is a local visual pref applied immediately (store + <html>
  // attrs), persisted locally, and mirrored to the server profile when signed in.
  // The OS reduced-motion setting still overrides 'full'/'system' at apply time.
  function changeAnimation(v: AnimationPreference) {
    setMotionPreference(v); saveMotionPreference(v); account.pushAnimation(v);
  }
  // Sound is a LOCAL, device-only preference (default off), never synced to the
  // server — so no account.push*, unlike the visual prefs above. The store
  // persists it to localStorage itself.
  function changeSound(v: SoundPreference) { setSoundPreference(v); }
  const soundLabel = (s: SoundPreference) => t(SOUND_LABEL_KEY[s]);
  // The ONLY sound wired in Stage 15.2: an explicit-gesture preview. Silent when off.
  function previewSound() { if (sound !== 'off') playSound('ui-click'); }
  // Favorite game pre-selects the Local/Host picker. Local pref + server profile
  // sync (signed in). onFavoriteGame lets the menu update its live picker default.
  // Only favorite-able (available) games are offered — a not-yet-released game is
  // not selectable as a favorite (none today; all six are released).
  function changeFavorite(v: FavoriteGame) {
    onFavoriteGame(v); saveFavoriteGame(v); account.pushFavoriteGame(v);
  }
  const favoriteOptions = SUPPORTED_FAVORITE_GAMES.map((id) => ({
    value: id,
    label: t(`gameType.${id}`),
    icon: GAME_EMOJI[id],       // emoji fallback if the emblem PNG 404s
    iconSrc: gameIconSrc(id),   // Stage 12.3 image emblem
  }));

  // Summary header (Stage 14.2): who you are + how your profile is stored. The
  // display name mirrors AccountBar's precedence (server name → local → Guest).
  const displayName = account.displayName ?? name ?? t('account.guestShort');
  // Sync state, three plain tiers — signed-in (cross-device) → guest session on
  // the server → local-only (no session / API down). Drives the status chip text.
  const status: { kind: 'synced' | 'guest' | 'local'; label: string } =
    account.signedIn ? { kind: 'synced', label: t('profile.statusSynced') }
      : account.hasSession ? { kind: 'guest', label: t('profile.statusGuest') }
        : { kind: 'local', label: t('profile.statusLocal') };

  return (
    <div className="profile-form">
      {/* Profile summary card: avatar + name + account line + favorite game +
          storage status. Read-only overview; the controls to change any of it
          live in the grouped sections below. Sign-in/out stays in AccountBar. */}
      <div className="profile-summary">
        <span className="profile-summary__avatar">
          <MyAvatar emoji={sanitizeAvatar(avatar, name)} imageUrl={account.avatarImageUrl} className="profile-summary__avatar-inner" />
        </span>
        <div className="profile-summary__meta">
          <span className="profile-summary__name">{displayName}</span>
          {account.signedIn && account.email ? (
            <span className="profile-summary__email">
              <span className="account-bar__chip" aria-hidden="true">G</span> {account.email}
            </span>
          ) : (
            <span className="profile-summary__sub">{t('account.guestShort')}</span>
          )}
          <div className="profile-summary__tags">
            <span className="profile-summary__fav" title={t('profile.favoriteGame')}>
              <GameIcon game={favoriteGame} size="sm" className="profile-summary__fav-icon" />
              <span className="profile-summary__fav-label">{t(`gameType.${favoriteGame}`)}</span>
            </span>
            <span className={`profile-summary__status profile-summary__status--${status.kind}`}>
              {status.label}
            </span>
          </div>
        </div>
      </div>

      {/* Explicit login / logout control — ALWAYS visible on entering Profile, not
          only in the top AccountBar (which scrolls out of view on this long form).
          Guest + API reachable → Sign in with Google; signed-in → account line +
          Sign out; API unreachable (no server/DB) → a clear "unavailable" note;
          still loading → a neutral checking state (never a premature Guest). */}
      <div className="profile-account">
        {account.loading ? (
          <span className="profile-account__note field__hint">{t('account.checking')}</span>
        ) : account.signedIn ? (
          <div className="profile-account__row">
            <span className="profile-account__status">
              <span className="account-bar__chip" aria-hidden="true">G</span> {t('account.signedInGoogle')}
            </span>
            <button type="button" className="btn btn--ghost btn--small"
              onClick={() => void account.logout()}>
              {t('account.logout')}
            </button>
          </div>
        ) : account.authAvailable ? (
          <div className="profile-account__row">
            <a className="btn btn--primary btn--small profile-account__signin" href={account.googleUrl} onClick={account.onSignInClick}>
              {t('account.google')}
            </a>
            <span className="profile-account__note field__hint">{t('account.signInCta')}</span>
          </div>
        ) : (
          // Not signed in AND sign-in unavailable — NEVER a dead-end. Distinguish a
          // reachable server with sign-in off (db_disabled) from an unreachable one
          // (network/CORS/wrong custom URL), and always offer a recovery action:
          // Retry, and — when a custom server is set — a one-tap reset to the default
          // (so a bad custom URL doesn't trap the user; no Advanced scrolling needed).
          <div className="profile-account__recovery">
            <span className="profile-account__note field__hint">
              {account.diagnostics.code === 'migration_required'
                ? t('account.migrationRequired')
                : account.diagnostics.code === 'db_error'
                  ? t('account.serverBusy')
                  : account.serverReachable ? t('account.signInUnavailable') : t('account.serverUnreachable')}
            </span>
            {/* Debug-safe diagnostics so the exact cause is visible (and copyable):
                default vs custom server, same/cross-origin, the /api/me status + code.
                Contains NO cookies / tokens / session / email. */}
            <pre className="profile-account__diag" aria-label={t('account.diagnostics')}>
              {formatAccountDiagnostics(account.diagnostics)}
            </pre>
            <div className="profile-account__row">
              <button type="button" className="btn btn--outline btn--small" onClick={() => account.retry()}>
                ↻ {t('account.retry')}
              </button>
              {customServer && (
                <button type="button" className="btn btn--ghost btn--small" onClick={resetToDefaultServer}>
                  {t('account.useDefaultServer')}
                </button>
              )}
              <button type="button" className="btn btn--ghost btn--small" onClick={() => void copyDiagnostics()}>
                {diagCopied ? `✓ ${t('account.copied')}` : t('account.copyDiagnostics')}
              </button>
            </div>
            {/* Same-origin: /auth/google/start is a top-level navigation to THIS site, so
                it can still work even when the fetch-based /api/me had a transient failure.
                Only offered when the API is same-origin AND we couldn't reach it (a 503
                db_disabled server genuinely has no sign-in, so it's not offered there). */}
            {account.diagnostics.sameOrigin && !account.serverReachable && (
              <a className="btn btn--outline btn--small profile-account__signin" href={account.googleUrl} onClick={account.onSignInClick}>
                {t('account.trySignIn')}
              </a>
            )}
          </div>
        )}
      </div>

      {!account.signedIn && (
        <p className="profile-summary__note field__hint">{t('profile.localPrefsNote')}</p>
      )}

      <h3 className="profile-section-head">{t('account.title')}</h3>

      <div className="field">
        <label className="field__label">{t('account.displayName')}</label>
        <input className="input" value={name} maxLength={20}
          onChange={(e) => changeName(e.target.value)} placeholder={t('form.name')} />
      </div>

      <div className="field">
        <label className="field__label">{t('lobby.avatar')}</label>
        <div className="avatar-row">
          {/* Circular preview: synced server image → local custom image → emoji. */}
          <span className="avatar-preview">
            <MyAvatar emoji={sanitizeAvatar(avatar, name)} imageUrl={account.avatarImageUrl} className="avatar-preview__inner" />
          </span>
          <div className="avatar-row__picker">
            {/* Emoji fallback identity — what online players still see. */}
            <span className="avatar-group__title">{t('avatar.emojiTitle')}</span>
            <SelectMenu
              ariaLabel={t('lobby.avatar')}
              className="avatar-picker"
              layout="grid"
              compactTrigger
              value={sanitizeAvatar(avatar, name)}
              onChange={changeAvatar}
              options={AVATARS.map((a) => ({ value: a, label: a, icon: a }))}
            />
          </div>
        </div>

        {/* Synced avatar (server, Stage 17.2) — signed-in only; visible in your
            profile now, on table/lobby seats in a later update. */}
        <div className="avatar-group">
          <span className="avatar-group__title">☁️ {t('avatar.syncedTitle')}</span>
          {account.signedIn ? (
            <>
              <div className="avatar-row__actions">
                <input ref={syncedFileRef} type="file" accept={AVATAR_ACCEPT_ATTR}
                  className="visually-hidden" onChange={onPickSynced} />
                <button type="button" className="btn btn--outline btn--small" disabled={syncedBusy}
                  onClick={() => syncedFileRef.current?.click()}>
                  {syncedBusy
                    ? `${syncedPhase === 'preparing' ? t('avatar.preparing') : t('avatar.uploading')}…`
                    : `☁️ ${t('avatar.uploadSynced')}`}
                </button>
                {account.avatarImageUrl && (
                  <button type="button" className="btn btn--ghost btn--small" disabled={syncedBusy}
                    onClick={() => void removeSyncedAvatar()}>
                    {t('avatar.removeSynced')}
                  </button>
                )}
              </div>
              {syncedError && (
                <p className="lobby-error avatar-error">
                  {syncedError}
                  {syncedErrorCode && <span className="avatar-error__code"> ({syncedErrorCode})</span>}
                </p>
              )}
              <p className="field__hint">{t('avatar.syncedHint')}</p>
            </>
          ) : (
            <p className="field__hint">{t('avatar.syncedGuestHint')}</p>
          )}
        </div>

        {/* This device (local-only, Stage 14.1) — never uploaded / on the wire. */}
        <div className="avatar-group">
          <span className="avatar-group__title">🖼️ {t('avatar.deviceTitle')}</span>
          <div className="avatar-row__actions">
            {/* A visually-hidden file input driven by a styled button (no native
                picker chrome). Accept is EXACTLY the png/jpeg/webp whitelist. */}
            <input ref={avatarFileRef} type="file" accept={AVATAR_ACCEPT_ATTR}
              className="visually-hidden" onChange={onPickAvatar} />
            <button type="button" className="btn btn--outline btn--small"
              onClick={() => avatarFileRef.current?.click()}>
              🖼️ {t('avatar.chooseLocal')}
            </button>
            {customAvatar && (
              <button type="button" className="btn btn--ghost btn--small" onClick={removeCustomAvatar}>
                {t('avatar.remove')}
              </button>
            )}
          </div>
          {avatarError && <p className="lobby-error avatar-error">{avatarError}</p>}
          <p className="field__hint">{t('avatar.localHint')}</p>
        </div>
      </div>

      <h3 className="profile-section-head">{t('profile.preferences')}</h3>

      <div className="field">
        <label className="field__label">{t('profile.favoriteGame')}</label>
        <SelectMenu
          ariaLabel={t('profile.favoriteGame')}
          className="game-picker"
          value={favoriteGame}
          onChange={(v) => changeFavorite(v as FavoriteGame)}
          options={favoriteOptions}
        />
        <p className="field__hint">{t('profile.favoriteGameHint')}</p>
      </div>

      <div className="field">
        <label className="field__label">{t('lang.label')}</label>
        <LanguageSelector />
      </div>

      <div className="field">
        <label className="field__label">{t('account.defaultTimer')}</label>
        <div className="segmented segmented--inline">
          {TIMER_OPTIONS.map((s) => (
            <button key={s} type="button"
              className={`segmented__tab ${defaultTimer === s ? 'segmented__tab--active' : ''}`}
              onClick={() => changeTimer(s)}>
              {s === 0 ? t('lobby.timerOff') : `${s}s`}
            </button>
          ))}
        </div>
      </div>

      <div className="field">
        <label className="field__label">{t('profile.sound')}</label>
        <div className="segmented segmented--inline" role="radiogroup" aria-label={t('profile.sound')}>
          {SOUND_PREFERENCES.map((s) => (
            <button key={s} type="button" role="radio" aria-checked={sound === s}
              className={`segmented__tab ${sound === s ? 'segmented__tab--active' : ''}`}
              onClick={() => changeSound(s)}>
              {soundLabel(s)}
            </button>
          ))}
        </div>
        <p className="field__hint">{t('profile.soundHint')}</p>
        <div className="sound-preview">
          <button type="button" className="btn btn--outline btn--small"
            disabled={sound === 'off'} onClick={previewSound}>
            🔈 {t('profile.soundPreview')}
          </button>
          {sound === 'off' && <span className="field__hint">{t('profile.soundPreviewOff')}</span>}
        </div>
      </div>

      <h3 className="profile-section-head">{t('profile.appearance')}</h3>

      <div className="field">
        <label className="field__label">{t('profile.appTheme')}</label>
        <div className="theme-picker" role="radiogroup" aria-label={t('profile.appTheme')}>
          {APP_THEMES.map((th) => (
            <button key={th} type="button" role="radio" aria-checked={appTheme === th}
              className={`theme-swatch ${appTheme === th ? 'theme-swatch--on' : ''}`}
              onClick={() => changeAppTheme(th)}>
              <span className={`theme-swatch__sample theme-swatch__sample--${th}`} aria-hidden="true">
                <span className="theme-swatch__felt" />
                <span className="theme-swatch__btn" />
              </span>
              <span className="theme-swatch__label">{t(APP_THEME_LABEL_KEY[th])}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="field">
        <label className="field__label">{t('profile.cardBack')}</label>
        <div className="cardback-picker" role="radiogroup" aria-label={t('profile.cardBack')}>
          {CARD_BACK_CHOICES.map((s) => (
            <button key={s} type="button" role="radio" aria-checked={cardBack === s}
              className={`cardback-swatch ${cardBack === s ? 'cardback-swatch--on' : ''}`}
              onClick={() => changeCardBack(s)} title={cardBackLabel(s)}>
              <span className="cardback-swatch__art">
                <picture>
                  <source srcSet={cardBackWebpUrl(resolveCardBack(s, appTheme))} type="image/webp" />
                  <img src={cardBackUrl(resolveCardBack(s, appTheme))} alt="" draggable={false} loading="lazy" decoding="async" />
                </picture>
              </span>
              <span className="cardback-swatch__label">{cardBackLabel(s)}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="field">
        <label className="field__label">{t('profile.cardFaces')}</label>
        <div className="cardface-picker" role="radiogroup" aria-label={t('profile.cardFaces')}>
          {CARD_FACE_THEMES.map((th) => (
            <button key={th} type="button" role="radio" aria-checked={cardFace === th}
              className={`cardface-swatch ${cardFace === th ? 'cardface-swatch--on' : ''}`}
              onClick={() => changeCardFace(th)} title={cardFaceLabel(th)}>
              {/* A tiny MOCK sample card (independent of the live global theme) so
                  each swatch always previews its OWN look. */}
              <span className={`cardface-sample cardface-sample--${th}`} aria-hidden="true">
                <span className="cardface-sample__index">A<span className="cardface-sample__suit">♠</span></span>
                <span className="cardface-sample__center">♠</span>
              </span>
              <span className="cardface-swatch__label">{cardFaceLabel(th)}</span>
            </button>
          ))}
        </div>
        <p className="field__hint">{t('profile.cardFacesHint')}</p>
      </div>

      <div className="field">
        <label className="field__label">{t('profile.animation')}</label>
        <div className="segmented segmented--inline" role="radiogroup" aria-label={t('profile.animation')}>
          {ANIMATION_PREFERENCES.map((a) => (
            <button key={a} type="button" role="radio" aria-checked={animation === a}
              className={`segmented__tab ${animation === a ? 'segmented__tab--active' : ''}`}
              onClick={() => changeAnimation(a)}>
              {t(ANIMATION_LABEL_KEY[a])}
            </button>
          ))}
        </div>
        <p className="field__hint">{t('profile.animationHint')}</p>
      </div>

      {pushAvailable() && (
        <div className="field">
          <label className="field__label">{t('profile.notifications')}</label>
          <div className="segmented segmented--inline" role="radiogroup" aria-label={t('profile.notifications')}>
            {(['on', 'off'] as const).map((v) => (
              <button key={v} type="button" role="radio" aria-checked={(push === 'on') === (v === 'on')} disabled={pushBusy}
                className={`segmented__tab ${(push === 'on') === (v === 'on') ? 'segmented__tab--active' : ''}`}
                onClick={() => {
                  setPushBusy(true);
                  void setPushEnabled(v === 'on').then(setPush).finally(() => setPushBusy(false));
                }}>
                {t(v === 'on' ? 'profile.notificationsOn' : 'profile.notificationsOff')}
              </button>
            ))}
          </div>
          <p className="field__hint">{t(push === 'denied' ? 'profile.notificationsDenied' : 'profile.notificationsHint')}</p>
        </div>
      )}

      {/* Stage 51.9: the store app always talks to the production server — no server picker. */}
      {!isNativeApp() && (<>
      <h3 className="profile-section-head">{t('profile.connection')}</h3>

      {/* Advanced connection (Stage 14.2): a normal player never sees a server
          address — the app auto-uses the default. Custom is an opt-in for LAN/dev/
          private deployments. A DEVICE setting (localStorage), never synced. */}
      <details className="advanced">
        <summary className="advanced__summary">
          🔌 {t('menu.advancedConnection')}
          <span className="advanced__status">· {customServer ? t('conn.custom') : t('conn.default')}</span>
        </summary>
        <div className="advanced__body">
          <p className="field__hint">{t('conn.help')}</p>
          <div className="segmented segmented--inline" role="radiogroup" aria-label={t('menu.advancedConnection')}>
            {(['default', 'custom'] as const).map((m) => (
              <button key={m} type="button" role="radio" aria-checked={serverMode === m}
                className={`segmented__tab ${serverMode === m ? 'segmented__tab--active' : ''}`}
                onClick={() => switchServerMode(m)}>
                {t(m === 'default' ? 'conn.useDefault' : 'conn.useCustom')}
              </button>
            ))}
          </div>
          {serverMode === 'custom' && (
            <div className="field conn-custom">
              <label className="field__label">{t('form.server')}</label>
              <input className={`input ${serverError ? 'input--error' : ''}`} value={serverDraft}
                onChange={(e) => { setServerDraft(e.target.value); setServerError(null); }}
                placeholder="ws://host-ip:3001/ws" spellCheck={false} autoCapitalize="none" />
              {serverError && <p className="lobby-error">{serverError}</p>}
              {isInsecureWsOnSecurePage(serverDraft) && (
                <p className="lobby-error">{t('menu.wssWarning')}</p>
              )}
              <div className="conn-custom__actions">
                <button type="button" className="btn btn--outline btn--small" onClick={applyCustomServer}>
                  {t('conn.apply')}
                </button>
                {customServer && (
                  <button type="button" className="btn btn--ghost btn--small" onClick={resetToDefaultServer}>
                    {t('conn.reset')}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </details>
      </>)}

      {/* Profile/settings auto-save locally, and auto-sync to the server on every
          change once there is a session (guest-session or signed-in). Before the
          first sync a guest can OPT IN to server sync — a secondary action, never
          a primary "save" button. Hidden when the API is unreachable (no-op). */}
      {account.apiReachable && !account.hasSession && (
        <div className="profile-form__sync">
          <button className="btn btn--ghost btn--small" disabled={account.syncing}
            onClick={() => void account.saveProgress({ name, avatar, lang, defaultTimer, cardStyle: cardBackToSetting(cardBack), animationPreference: animation, favoriteGame: sanitizeFavoriteGame(favoriteGame), cardFaceTheme: cardFace })}>
            {account.syncing ? `${t('net.connecting')}…` : `☁️ ${t('account.syncProfile')}`}
          </button>
          <p className="field__hint">{t('account.signInCta')}</p>
        </div>
      )}

      {/* Stage 50 — store requirements: the privacy policy and self-service deletion. */}
      <div className="profile-legal">
        <a className="profile-legal__link" href="/privacy.html" target="_blank" rel="noopener"
          onClick={(e) => { // Stage 51.7: in the app open the policy in the system browser
            if (!isNativeApp()) return;
            e.preventDefault();
            const url = SERVER_HTTP + '/privacy';
            const browser = nativePlugin<{ open(o: { url: string }): Promise<void> }>('Browser');
            if (browser) void browser.open({ url }); else window.open(url, '_blank');
          }}>{t('legal.privacy')}</a>
        <DeleteAccount account={account} />
      </div>
    </div>
  );
}
