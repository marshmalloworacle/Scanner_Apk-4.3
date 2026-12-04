'use strict';
// Run AFTER `npx cap add android`. Applies: icons+splash, background foreground-service, manifest permissions, release signing, version from package.json.
// Zero dependencies. Safe to run twice.
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), app = path.join(root, 'android', 'app');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
if (!fs.existsSync(app)) throw new Error('android/ not found - run `npx cap add android` first');
const rd = p => fs.readFileSync(p, 'utf8'), wr = (p, s) => fs.writeFileSync(p, s);

// 1. icons + splash
(function copy(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const f of fs.readdirSync(from)) {
    const a = path.join(from, f), b = path.join(to, f);
    fs.statSync(a).isDirectory() ? copy(a, b) : fs.copyFileSync(a, b);
  }
})(path.join(root, 'android-res', 'res'), path.join(app, 'src', 'main', 'res'));

// 2. Java sources (service, plugin, MainActivity)
const jdir = path.join(app, 'src', 'main', 'java', 'com', 'alphascanner', 'app');
fs.mkdirSync(jdir, { recursive: true });
for (const f of fs.readdirSync(path.join(root, 'android-src'))) fs.copyFileSync(path.join(root, 'android-src', f), path.join(jdir, f));

// 3. Manifest
const mp = path.join(app, 'src', 'main', 'AndroidManifest.xml'); let m = rd(mp);
const perms = ['FOREGROUND_SERVICE', 'FOREGROUND_SERVICE_DATA_SYNC', 'POST_NOTIFICATIONS', 'WAKE_LOCK', 'REQUEST_IGNORE_BATTERY_OPTIMIZATIONS'];
for (const p of perms) if (!m.includes('android.permission.' + p + '"')) m = m.replace('</manifest>', '    <uses-permission android:name="android.permission.' + p + '" />\n</manifest>');
if (!m.includes('ScannerForegroundService'))
  m = m.replace('</application>', '    <service android:name=".ScannerForegroundService" android:exported="false" android:foregroundServiceType="dataSync" />\n    </application>');
wr(mp, m);

// 4. Gradle: version + release signing from env (CI supplies it)
const gp = path.join(app, 'build.gradle'); let g = rd(gp);
const [maj, min, pat] = String(pkg.version).split('.').map(Number);
g = g.replace(/versionCode \d+/, 'versionCode ' + (maj * 10000 + min * 100 + pat)).replace(/versionName "[^"]*"/, 'versionName "' + pkg.version + '"');
if (!g.includes('signingConfigs')) {
  g = g.replace('    buildTypes {', `    signingConfigs {
        release {
            def ks = System.getenv("ANDROID_KEYSTORE_FILE")
            if (ks) {
                storeFile file(ks)
                storePassword System.getenv("ANDROID_KEYSTORE_PASSWORD")
                keyAlias System.getenv("ANDROID_KEY_ALIAS")
                keyPassword System.getenv("ANDROID_KEY_PASSWORD")
            }
        }
    }
    buildTypes {`);
  g = g.replace("        release {\n            minifyEnabled false", "        release {\n            signingConfig signingConfigs.release\n            minifyEnabled false");
}
wr(gp, g);
console.log('android patched: icons, splash, foreground service, manifest, signing, version ' + pkg.version);
