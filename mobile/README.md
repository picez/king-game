# Card Majlis — Capacitor Android app (Stage 51.x)

`mobile/` wraps the app-mode web build (`dist-app/`) into an Android app (`com.cardmajlis.app`).

> `mobile/` has its OWN `package.json` and `package-lock.json` (generated with npm 11).
> CI never installs it and the root `package-lock.json` must stay untouched. Run
> `npm install` only inside `mobile/`.

## Build (debug APK)

```bash
# from the repo root
npm run build:app                 # vite build --mode app -> dist-app/ (native env, no sw.js/chat-media/cards preview)
cd mobile && npm install          # first time only
npx cap sync android              # copies dist-app/ + plugins into mobile/android
cd android
export JAVA_HOME="C:/Program Files/Android/Android Studio/jbr"   # Android Studio JBR (JDK 21)
./gradlew assembleDebug           # -> app/build/outputs/apk/debug/app-debug.apk
```

Gradle needs the SDK path: create `mobile/android/local.properties` (git-ignored) with
`sdk.dir=C\:/Users/<you>/AppData/Local/Android/Sdk`.

## Release (signed APK + AAB)

Release signing reads environment variables only (never commit keys). Without them the
release build still configures, but is unsigned. The owner-held key lives outside the repo
(`C:\Users\User\CardMajlisKeys\`: `card-majlis-release.jks` and `KEYSTORE_PASSWORD.txt` with
`keystore=`, `alias=`, `storePassword=`, `keyPassword=` lines). Map them to the env vars without printing them:

```bash
f=/c/Users/User/CardMajlisKeys/KEYSTORE_PASSWORD.txt
g(){ grep -E "^$1=" "$f" | head -1 | cut -d= -f2- | tr -d '\r'; }
export CM_KEYSTORE="C:/Users/User/CardMajlisKeys/card-majlis-release.jks"
export CM_KEYSTORE_PASS="$(g storePassword)" CM_KEY_ALIAS="$(g alias)" CM_KEY_PASS="$(g keyPassword)"
export JAVA_HOME="C:/Program Files/Android/Android Studio/jbr"
npm run build:app && cd mobile && npx cap sync android && cd android \
  && ./gradlew assembleRelease bundleRelease
```

Outputs: `mobile/android/app/build/outputs/apk/release/app-release.apk` and
`.../bundle/release/app-release.aab`. Copy them to `C:\Users\User\CardMajlisKeys\builds\CardMajlis-<version>-capacitor.apk/.aab`
(never into the repo). Verify the signature:

```bash
"$LOCALAPPDATA/Android/Sdk/build-tools/<ver>/apksigner.bat" verify --print-certs app-release.apk
# SHA-256 must be AF:FC:A7:44:...:8A:F1:EB (the same key as the old TWA)
```

R8/minify is on for release; the 0.10.0 build starts and plays fine with the default rules.
`allowBackup` is off: the sign-in token lives in Capacitor Preferences and must not be restored to another device.

## Emulator checks

AVD `Medium_Phone_API_36.1` (start with PowerShell `Start-Process emulator.exe -avd Medium_Phone_API_36.1 -port 5556`),
always address it as `adb -s emulator-5556`. Install: `adb -s emulator-5556 install -r app-release.apk`; launch:
`adb -s emulator-5556 shell monkey -p com.cardmajlis.app -c android.intent.category.LAUNCHER 1`.
Offline: `adb -s emulator-5556 shell cmd connectivity airplane-mode enable|disable`. Back button: `... input keyevent 4`.

## Evidence (release APK 0.9.0 base; Stage 52 rows pending, Android 36 emulator)

| Check | Result | Date |
|---|---|---|
| App starts, menu shown, no JS errors in logcat | PASS | 2026-12-03 |
| Safe-area insets (content below status bar and above nav bar) | PASS | 2026-12-03 |
| Release APK signature SHA-256 AF:FC:A7:44:...:8A:F1:EB | PASS | 2026-12-03 |
| Offline bot game (airplane mode on) | PASS | 2026-12-03 |
| Solitaire opens | PASS | 2026-12-03 |
| Back button closes a panel / solitaire to the menu | PASS | 2026-12-03 |
| Back button at the menu root asks "Exit Card Majlis?" | PASS | 2026-12-03 |
| Privacy link opens in the browser (Chrome Custom Tab) | PASS | 2026-12-03 |
| Fresh launch + 2x `pm clear` relaunch shows the menu (Klondike did not reappear) | PASS | 2026-12-03 |
| Status bar dark navy with LIGHT icons (`plugins.SystemBars.style: 'DARK'`, Capacitor 9 otherwise follows the device theme) | PASS after fix (clock/battery clearly light, insets unchanged) | 2026-12-03 |
| Guest bootstrap against prod (guest name, no Retry) | PASS | 2026-12-03 |
| Online room create; copied link is `https://king-game-cqgd.onrender.com/?room=<CODE>` | PASS | 2026-12-03 |
| Sticker picker absent in chat (Emoji / On table tabs only) | PASS | 2026-12-03 |
| Leave an online game via the door button | PASS | 2026-12-03 |
| Incoming invite App Link opens the app (warm and cold) with Join pre-filled; `pm get-app-links` = verified | PASS | 2026-12-03 |
| Google sign-in opens a Custom Tab on accounts.google.com; back returns with no error banner | PASS up to the Google page; round trip = owner check | 2026-12-03 |
| Voice: RECORD_AUDIO prompt appears from the mic button (guest) | PASS | 2026-12-03 |
| Back closes the How-to-play modal; at menu root asks "Exit Card Majlis?" | PASS | 2026-12-03 |
| Logcat: no FATAL / uncaught JS errors | PASS | 2026-12-03 |
| Delete account | owner check (needs a signed-in account) | - |
| `MIN_APP_VERSION=99.0.0` shows the update screen | covered by tests (needs a server env change) | - |
| Stage 52: screen stays on at the table (keep-awake) | ✅ KEEP_SCREEN_ON on the Klondike board; cleared after back to menu | emulator 0.10.0 release APK, 2026-12-03 |
| Stage 52: native share for invites | ✅ Lobby «Share» opens the Android share sheet with the room link | emulator 0.10.0 release APK, 2026-12-03 |
| Stage 52: Midnight splash screen | ✅ Midnight splash, hidden after first render | emulator 0.10.0 release APK, 2026-12-03 |
| Stage 52: tablets rotate | ✅ phone (sw411dp) stays portrait with auto-rotate on; tablet: owner check | emulator 0.10.0 release APK, 2026-12-03 |
| Stage 52: Play review prompt after wins | unit-tested; needs a Play-installed build (owner check) | - |
| Stage 52: in-app updates | unit-tested; needs a Play-installed build (owner check) | - |
| Stage 52: silent session renewal | unit-tested + Postgres integration (16/16) | - |
| Stage 52: smaller package (WebP only) | ✅ faces + backs render from WebP; release APK 4.9 MB, AAB 5.7 MB | emulator 0.10.0 release APK, 2026-12-03 |
| Stage 52: app crash reports in admin («Застосунок») | ✅ prod: app request 200, website request 404 | prod 0.10.0, 2026-12-03 |
| Stage 52: push for your turn / invites | owner check after Firebase | - |

## Notes

- `versionName` is read from the root `package.json` version; `versionCode` is 1001 (bump manually).
- The app talks to `https://king-game-cqgd.onrender.com` (`build:app` sets `VITE_APP_TARGET=native`,
  `VITE_SERVER_URL` and `VITE_WS_URL` to `wss://king-game-cqgd.onrender.com/ws`).
- App Links (`autoVerify`) need `/.well-known/assetlinks.json` from the server to list the release key
  fingerprint for `com.cardmajlis.app` (same package + key as the TWA in `android-twa/`).
- Launcher icons are copied from `android-twa/`; splash/status background is Midnight `#0B0E15`.

## Native plugins (Stage 52.1)

Five plugins declare `@capacitor/core` peer `>=8` or `>=9`, so they install against Capacitor 9 without overrides. `@capacitor-community/in-app-review` (8.0.0, latest) was dropped: its `android/build.gradle` uses `proguard-android.txt`, which AGP 9 rejects (build fails). Replaced by a ~25-line local plugin `InAppReviewPlugin.java` (Google Play `com.google.android.play:review`, registered in `MainActivity`, JS name `InAppReview`, method `requestReview()`).

| Plugin | Version | Peer `@capacitor/core` |
| --- | --- | --- |
| `@capacitor/share` | ^9.0.2 | >=9.0.0 |
| `@capacitor/splash-screen` | ^9.0.2 | >=9.0.0 |
| `@capacitor/push-notifications` | ^9.0.2 | >=9.0.0 |
| `@capacitor-community/keep-awake` | ^8.0.1 | >=8.0.0 |
| `@capawesome/capacitor-app-update` | ^8.1.1 | >=8.0.0 |

- Push builds without `google-services.json`: `android/app/build.gradle` applies the google-services plugin only if the file exists.
- Splash: Midnight `#0B0E15` + launcher artwork (`drawable/splash_icon.xml`); `main.tsx` hides it after the first render, the 4 s auto-hide is a safety net.
- Orientation: no manifest lock; `MainActivity` locks portrait only when `smallestScreenWidthDp < 600`, tablets rotate.

## Push notifications (Stage 52.7) — off until the owner configures Firebase

What it does: "Your turn" (when the player on the clock has no open socket in the room, or the app
reported it is in the background; at most once a minute per player, never for bots) and a friend's
room invite (also to a friend who is offline but has the app with notifications on; at most one push
per sender → friend every 30 s). Both the room socket and the menu presence socket report background. A tap opens the
app and prefills the Join sheet with the room (or just foregrounds it if that room is the saved
session). The app asks for permission the first time the player enters an online room, never at
launch; Profile > «Сповіщення» turns it off (the server forgets this device's token) or on again.

Until both halves below are done nothing changes: the server logs one line
`push notifications: disabled (FCM_SERVICE_ACCOUNT not set)`, and an APK built without
`google-services.json` never calls the native `register()` (it would crash without Firebase) and
shows no toggle — `npm run build:app` prints `push notifications: off (no google-services.json)`.

Owner steps:

1. https://console.firebase.google.com → **Add project** (any name, e.g. `card-majlis`; Analytics not needed).
2. In the project: **Add app → Android**, package name **`com.cardmajlis.app`** (nickname optional,
   SHA-1 not needed for messaging). Download **`google-services.json`** and put it at
   **`mobile/android/app/google-services.json`**. It is git-ignored — keep your own copy.
3. Google Cloud console of the same project → **IAM & Admin → Service accounts → Create service
   account** (e.g. `push-sender`), role **Firebase Cloud Messaging API Admin**. Open it → **Keys →
   Add key → JSON** → a file downloads. Check **APIs & Services** has **Firebase Cloud Messaging API**
   enabled (it is by default for Firebase projects).
4. Render → the web service → **Environment** → add **`FCM_SERVICE_ACCOUNT`** = the whole JSON file
   content (paste as is). Save → redeploy (not during live games). The log must then show
   `push notifications: enabled (FCM project <id>)`.
5. Apply migration **`0020_push_tokens.sql`** in prod (`npm run db:migrate`, local backup first).
   When enabling Firebase also add a monochrome (white-on-transparent) notification icon
   `ic_stat_notify` under `mobile/android/app/src/main/res/drawable*/` and, in `AndroidManifest.xml`
   inside `<application>`, `<meta-data android:name="com.google.firebase.messaging.default_notification_icon"
   android:resource="@drawable/ic_stat_notify" />`; without it Android shows a grey square.
6. Rebuild the app with the json in place (`npm run build:app` must print `push notifications: on`),
   `npx cap sync android`, build + upload the AAB as usual.

Release note: once app 0.10.0 is in the store, do not roll the server back below Stage 52, and
always apply migration 0020 before deploying the server.

Check on a phone: enter an online room → allow notifications → go home → when your turn comes the
notification arrives; tap → the app opens. Profile > Сповіщення > Вимкнено → no more pushes.

Server details: `server/push/fcm.ts` (no SDK: service-account JWT signed with `node:crypto`, OAuth2
access token cached until ~5 min before expiry, `POST https://fcm.googleapis.com/v1/projects/<id>/messages:send`;
10 s timeout per request; a `UNREGISTERED` / 404 `NOT_FOUND` token is deleted; failures are logged
once a minute per status + error code, never the token; a PEM that does not parse → `disabled (invalid key)`), `server/push/notify.ts` (decisions, cooldown, texts in uk/en/de/ar
by the player's saved language, Ukrainian otherwise), table `push_tokens` (tied to the bearer session:
logout drops that device's tokens; account deletion cascades).
