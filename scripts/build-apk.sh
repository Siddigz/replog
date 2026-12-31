#!/bin/bash
# Builds RepLog.apk, signed with a key kept only on this computer.
set -euo pipefail
cd "$(dirname "$0")/.."

export JAVA_HOME=${JAVA_HOME:-/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home}
export ANDROID_HOME=${ANDROID_HOME:-/opt/homebrew/share/android-commandlinetools}
export GRADLE_USER_HOME=$PWD/.gradle-home ANDROID_USER_HOME=$PWD/.android-home
export EXPO_NO_TELEMETRY=1 CI=1 NODE_ENV=production
tools=$ANDROID_HOME/build-tools/37.0.0
mkdir -p "$ANDROID_USER_HOME"

npx expo prebuild --platform android --clean --no-install
(cd android && ./gradlew :app:assembleRelease --max-workers=4 --no-daemon --console=plain)
node scripts/licences.ts

# Made once and never overwritten: with another key, a new version can't be installed over the old one.
if [ ! -f keys/replog.keystore ]; then
  echo "There is no key in keys/, so this makes a new one."
  mkdir -p keys
  [ -s keys/password ] || (umask 077 && openssl rand -hex 16 > keys/password)
  "$JAVA_HOME/bin/keytool" -genkeypair -keystore keys/replog.keystore -alias replog \
    -storepass:file keys/password -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=RepLog"
fi
"$tools/apksigner" sign --ks keys/replog.keystore --ks-pass file:keys/password \
  --out RepLog.apk android/app/build/outputs/apk/release/app-release.apk
rm -f RepLog.apk.idsig
"$tools/apksigner" verify --verbose RepLog.apk
"$tools/aapt2" dump permissions RepLog.apk
ls -l RepLog.apk
# The certificate of the key that the owner's app is signed with, which is no secret.
signer=$("$tools/apksigner" verify --print-certs RepLog.apk)
if [[ $signer != *"SHA-256 digest: $(cat scripts/signer.sha256)"* ]]; then
  echo
  echo "For trying out only: this APK is signed with another key than the owner's app, and can never update it."
fi
