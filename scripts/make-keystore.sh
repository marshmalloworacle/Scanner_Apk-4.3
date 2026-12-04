#!/usr/bin/env bash
# One-time: create your permanent Android signing key and (if the GitHub CLI is logged in) store it as repo secrets.
# Run this in GitHub Codespaces or any terminal that has Java (keytool). The key NEVER goes into git (*.jks is ignored).
#   bash scripts/make-keystore.sh
# Without this key every build is signed with a one-off key, and a new APK cannot update the installed one.
set -euo pipefail
command -v keytool >/dev/null || { echo "keytool not found - install a JDK first (Codespaces already has one)."; exit 1; }
JKS="${JKS:-scanner-release.jks}"; ALIAS=scanner
[ -e "$JKS" ] && { echo "$JKS already exists - refusing to overwrite your key. Move it away first."; exit 1; }
read -r -s -p "Choose a key password (min 8 chars, you do not need to remember it if you keep the .jks safe): " PASS; echo
[ "${#PASS}" -ge 8 ] || { echo "Password too short."; exit 1; }
keytool -genkeypair -keystore "$JKS" -storepass "$PASS" -keypass "$PASS" -alias "$ALIAS" \
  -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Scanner, O=Alpha, C=NG" >/dev/null
B64=$(base64 -w0 "$JKS" 2>/dev/null || base64 "$JKS" | tr -d '\n')
if command -v gh >/dev/null && gh auth status >/dev/null 2>&1; then
  printf '%s' "$B64"   | gh secret set ANDROID_KEYSTORE_BASE64
  printf '%s' "$PASS"  | gh secret set ANDROID_KEYSTORE_PASSWORD
  printf '%s' "$PASS"  | gh secret set ANDROID_KEY_PASSWORD
  printf '%s' "$ALIAS" | gh secret set ANDROID_KEY_ALIAS
  echo "Done: the 4 secrets are saved on the current repo."
else
  F=keystore-secrets.txt   # git-ignored
  { echo "ANDROID_KEYSTORE_BASE64=$B64"; echo "ANDROID_KEYSTORE_PASSWORD=$PASS"; echo "ANDROID_KEY_ALIAS=$ALIAS"; echo "ANDROID_KEY_PASSWORD=$PASS"; } > "$F"
  echo "gh CLI not logged in. Values written to $F - add each as a repo secret (Settings > Secrets and variables > Actions), then delete $F."
fi
echo
echo "IMPORTANT: keep a private backup of $JKS (not in git). If you lose it you can never update the installed app."
