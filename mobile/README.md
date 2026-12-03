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

## Release (signed)

Release signing reads environment variables only (never commit keys). Without them the
release build still configures, but is unsigned.

```bash
export CM_KEYSTORE=/path/to/release.jks CM_KEYSTORE_PASS=... CM_KEY_ALIAS=... CM_KEY_PASS=...
./gradlew assembleRelease         # APK;  ./gradlew bundleRelease for the Play .aab
```

## Notes

- `versionName` is read from the root `package.json` version; `versionCode` is 1000 (bump manually).
- The app talks to `https://king-game-cqgd.onrender.com` (`build:app` sets `VITE_APP_TARGET=native`,
  `VITE_SERVER_URL` and `VITE_WS_URL` to `wss://king-game-cqgd.onrender.com/ws`).
- App Links (`autoVerify`) need `/.well-known/assetlinks.json` from the server to list the release key
  fingerprint for `com.cardmajlis.app` (same package + key as the TWA in `android-twa/`).
- Launcher icons are copied from `android-twa/`; splash/status background is Midnight `#0B0E15`.
