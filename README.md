# Scanner 4.4.0 (Alpha Scanner)

The market scanner from Trading_Robot_Master_Pro v4.3.3, on its own, as a Windows `.exe` and an Android `.apk`.
Open it online and it scans every Bybit USDT perpetual and shows the setups to take. Nothing else needs to run.

- **Read-only.** Public Bybit market data only. No API keys, no orders, nothing can lose money inside the app.
- **Same engine as the robot.** The 7 strategies, regime router, scoring and liquidation maths are the robot's own files,
  unchanged (one tiny edit in the Bybit client for old Android WebViews / no CORS preflight). `npm test` proves it finds
  the identical 35 trades as the robot on the same data (`tests/golden.json`).
- **Each card:** symbol, LONG/SHORT, score + grade, strategy, regime, entry / stop / target / R:R, quantity, margin,
  notional, risk $, reward $, liquidation price, distance of price from entry. **Copy** puts the trade on the clipboard.
- **Sizing:** qty = balance x risk% / |entry - stop|, rounded to Bybit's lot step. Changing balance/risk/leverage
  re-sizes instantly, no rescan. Setups your balance can't take (below min lot, margin > balance, stop too near
  liquidation) are hidden by default, with a count; tick "Show ones I can't afford" to see them.
- **Defaults (your robot's):** score >= 85, R:R >= 2, $100 balance, 1.5% risk, 10x, BTC/ETH excluded, min 24h volume $1M
  (set to 0 for literally every coin), auto-scan every 5 min. All editable in Settings.

## New in v1.1
- **Live prices:** every card shows the current price (refreshed every 5 s from Bybit's all-tickers call), distance from entry, and a
  freshness chip using the robot's own rules: FRESH, or EXPIRED once price ran >0.25R past entry (don't chase), moved >0.6R against, or is >4 h old.
  Expired setups are hidden by default (toggle "Hide expired").
- **Tracker tab:** every fresh qualified setup is recorded when first seen and followed until target or stop (live ticks + 15m candle wicks;
  a candle touching both counts the STOP first; trades close at market after 24 h, adjustable). Shows win rate, total R, average R, paper P&L at
  your risk size, profit factor, hold time and a per-strategy breakdown. "Copy CSV" exports it. This is the evidence for which strategies to trust.
- **Alerts:** a notification (Windows toast / Android notification), beep, vibrate and in-app toast when a new takeable setup scores >= 90 (editable),
  and when a tracked trade hits target or stop. Settings -> "Enable & test alerts". Max 3 new-setup alerts per scan, then a "+N more" summary.
  Windows works while minimised. Android only works while the app is open: turn on "Keep screen awake". True background alerts on a locked phone
  need a foreground-service build (not included).

## New in 4.4.0 (engine unchanged: `npm test` still proves the same 35 trades as the robot)
- **One permanent download link.** Every push to `main` builds and refreshes a GitHub Release. The newest Android app is always at
  `https://github.com/<owner>/<repo>/releases/latest/download/Scanner.apk` (Windows: `Scanner-Portable.exe`, `Scanner-Setup.exe` on the same page).
  If the repo is private, open the link while signed in to GitHub (phone browser or the GitHub app).
- **Live prices over WebSocket** (Bybit public stream, no keys). Only the coins you are looking at (setups + open trades) are subscribed, so it is light on battery and data.
  Targets/stops now trigger within a second. If the stream drops or is blocked the app falls back to the old REST polling by itself. Switch off in Settings -> "Live price stream".
- **Faster restarts.** Candles are saved on the device (IndexedDB). After a restart only the missing candles are downloaded (5 instead of 200 per coin and timeframe).
  On a brand-new install, setups now appear **while the first scan runs** instead of after it.
- **Blocked-network help.** Settings -> **Test connection** checks each Bybit address and the live stream and says what works. If your network blocks Bybit,
  enter your own proxy/mirror address in "Custom Bybit API address". After a failed scan the app retries after 15 s, 30 s, 60 s... instead of waiting a full interval.
  A clear message tells you what to try (mobile data, other Wi-Fi, VPN).
- Fixed: the old "refresh last 5 candles" shortcut could leave holes in the cached history after a long pause; it now fetches exactly what is missing.

## New in 4.3.3 (packaging release, engine unchanged)
- **Output files are named Scanner_4.3.3** (`Scanner_<version>-Portable.exe`, `Scanner_<version>-Setup.exe`, `Scanner_<version>.apk`). The app itself still says "Alpha Scanner".
- **Signed release APK** (not a debug build) using your own permanent key.
- **Background alerts on Android:** a foreground service keeps scanning with the screen off or the app minimised. A small "Scanner is running" notification shows while it is on.
  Settings -> "Keep scanning in background" (default yes) -> tap **Allow background (battery)** once and choose Allow.
- **App icon + splash screen** (Windows + Android). Regenerate with `python3 scripts/make-icons.py`.

- **List tab:** every signal in a table, newest on top: entry, SL, TP, current/exit price, move %, P&L in dollars (uses your balance and risk % from Settings), R and status. Filter All/Open/Closed. On phones each signal is a compact card.
- **Setups tab** now sorts newest-first by default.

## Get the .exe and .apk (one click, free)
1. Put this folder in a GitHub repo (keep `.github`). **Never commit a `.jks` file** (already git-ignored). Make the repo **private**.
2. Create your permanent signing key once: open the repo in Codespaces and run `bash scripts/make-keystore.sh`. It creates the key and, if `gh` is logged in
   (it is in Codespaces), saves the 4 secrets for you. Keep a private backup of the `.jks` file.
3. Push to `main` (or Actions -> "Build Scanner..." -> **Run workflow**). About 10-15 minutes later the **Releases** page has `Scanner.apk`, `Scanner-Portable.exe`, `Scanner-Setup.exe`.
   The permanent APK link is `https://github.com/<owner>/<repo>/releases/latest/download/Scanner.apk`.

### Signing key (manual way, if you do not use the script)
Repo -> Settings -> Secrets and variables -> Actions -> New repository secret:
`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` (= `scanner`), `ANDROID_KEY_PASSWORD` (same as the keystore password).
Keep the `.jks` file safe: lose it and you can never update the installed app (you would have to uninstall first).
Without the secrets the build still works but uses a one-off key, so every new APK must be installed after uninstalling the old one.

## Install
- **Windows:** run `Scanner-Portable.exe` (no install) or the Setup file. It is unsigned, so Windows SmartScreen says "unknown publisher": More info -> Run anyway.
- **Android:** open the download link above on the phone (or copy `Scanner.apk` to it), open the file, allow "install unknown apps". If an older debug build is installed, uninstall it first (different signature).
- **Android 13+:** allow notifications when asked. On Xiaomi/Oppo/Samsung also set battery to "Unrestricted" for Scanner.

## Notes
- The very first scan fetches about 2,000 candle requests and takes a few minutes (setups show up as they are found); later scans, and restarts, only fetch what is missing.
- Custom API address on Windows: the address must send CORS headers (a Cloudflare Worker or nginx proxy that adds `Access-Control-Allow-Origin: *`). On Android no CORS setup is needed.
- With background mode on, Android keeps scanning while minimised. Some phone brands still kill background apps: set battery to Unrestricted. Android 15 limits this type of service to about 6 h per 24 h; reopening the app resets it.
- If api.bybit.com is unreachable the app automatically tries Bybit's alternative domain api.bytick.com and remembers whichever works. If both are blocked on your network the status light shows OFFLINE and the last results stay on screen.
- Scores rate setup quality, not win probability. Setups go stale: check "Price vs entry" before acting.
- Dev: `node scripts/bundle.js` rebuilds `www/engine.js` from `core/src`; `npm start` runs the desktop app.
