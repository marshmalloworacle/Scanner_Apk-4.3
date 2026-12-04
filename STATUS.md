# STATUS.md - Alpha Scanner (resume file)
Source: Trading_Robot_Master_Pro v4.3.3 scanner only. Layout: `core/src` (robot engine copied unchanged + shims: config, logger, evidence, exchanges facade;
`scan/appScanner.js` = scan loop + sizing) -> `scripts/bundle.js` -> `www/engine.js` -> `www/app.js|css|html`. Wrappers: `electron/main.js` (Windows), `capacitor.config.json` (Android, CapacitorHttp for CORS).
CI: `.github/workflows/build.yml` (test, windows, android). Tests: 7 pass (golden parity vs robot, sizing, 5 tracker).
Decisions: native exe+apk, trade cards only, Bybit only, all USDT perps (min volume setting), size from balance + risk % (default $100 / 1.5%), GitHub builds binaries.
NOT verified: Electron/Capacitor/Gradle builds were not run in the authoring sandbox (no internet). UI verified in headless Chromium on simulated data.
Ideas not built: alerts, built-in paper tracker, Bitget/MEXC feeds, WebSocket live prices, signed release APK/icon.

v1.1 added: `core/src/scan/tracker.js` (Ledger), `core/src/signals/expiry.js` (robot's freshness rules), `www/alerts.js`, Tracker tab, live 5s ticker polling, alerts via Electron Notification / Capacitor LocalNotifications. Browser e2e (sim data) verified: scan -> track -> forced TP/SL -> toasts + notifications.
Still unverified: real Bybit data, Electron/Capacitor/Gradle builds, Android notification permission flow.

v4.3.3 (packaging): version 4.3.3; outputs named Scanner_4.3.3-*; `scripts/android-patch.js` (run after `cap add android`) applies icons/splash from `android-res/`, Java foreground service + plugin from `android-src/` (ScannerService: start/stop/status/requestBatteryExemption), manifest permissions, release signing via env vars, versionCode 40303. UI: Settings `bgAlerts` + "Allow background (battery)" button. CI uses `npm ci`, assembleRelease, apksigner verify, secrets-based keystore (fallback one-off key).
Verified here: 7 tests pass; `cap add android` + patch script run clean and idempotent on the real template; electron-builder produced Scanner_4.3.3-Portable.exe (Linux). 
NOT verified: Gradle/APK build, foreground service on a real phone, NSIS installer (needs Windows runner / wine), real Bybit data.

v4.3.3 fix: Bybit client now falls back api.bybit.com -> api.bytick.com (tests/fallback.test.js). Reported by user: 'Failed to fetch' on Windows; api.bybit.com did not load in their browser either (network-level block).

v4.3.3 UI: new List tab (renderList in www/app.js, table CSS in app.css with <=700px card layout); Setups default sort 'new' using ledger openedAt (foundAt is re-stamped each scan); one-time migration flag UI.v433.

v4.4.0: LiveTickers (core/src/market/liveFeed.js, WebSocket tickers.<SYM>, ping 20 s, stale watchdog, REST fallback in app.js poll()); candle persistence (www/store.js IndexedDB + dataFeed.attachStore/warmFromStore, gap-aware tail fetch);
runScan onPartial (setups shown during the first scan when no saved result); bybit.js setCustomHost/probe/getHostInfo + Settings 'Test connection' + 15 s/30 s/60 s retry after a failed scan;
workflow publishes GitHub Release (Scanner.apk fixed name at /releases/latest/download/); scripts/make-keystore.sh. Tests: 17 pass (new: liveFeed x6, cache x3).
Verified here: node tests; headless Chromium against simulated REST + fake WebSocket (cold scan, partial results, subscribe set, tick->WIN->toast, Test connection, IndexedDB restart = 90 tail refreshes of 5 candles, offline banner + auto-retry).
NOT verified here (no Bybit / Android SDK / GitHub Actions access in the authoring sandbox): the real Bybit WebSocket handshake, Gradle APK build + release job, install/update on a phone, foreground service with the stream.
