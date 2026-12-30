#!/bin/bash
# Installs a new APK over the last one on the test emulator, and checks that the app opens with both.
# Usage: scripts/try-update.sh <new.apk> [last.apk]
# It removes RepLog from that emulator first. No other emulator or phone is touched.
set -euo pipefail
cd "$(dirname "$0")/.."
new=$1 last=${2:-}
# Always this one, whatever the environment says, since RepLog and its data are removed from it.
avd=replog
app=com.siddigz.replog
serial=

export ANDROID_HOME=${ANDROID_HOME:-/opt/homebrew/share/android-commandlinetools}
export ANDROID_AVD_HOME=$PWD/.android-home/avd
adb=$ANDROID_HOME/platform-tools/adb

name_of() { "$adb" -s "$1" emu avd name 2>/dev/null | head -1 | tr -d '\r'; }

# By its name, since the owner's emulator or another one can have any port.
find_emulator() {
  for one in $("$adb" devices | awk '/^emulator-.*device$/ { print $1 }'); do
    if [ "$(name_of "$one")" = "$avd" ]; then
      serial=$one
      return
    fi
  done
  return 1
}

if ! find_emulator; then
  "$ANDROID_HOME/emulator/emulator" -avd "$avd" -no-window -no-audio -no-boot-anim -no-snapshot -no-metrics >/dev/null 2>&1 &
  # By its name here too, since another emulator can have taken the port.
  trap '[ -z "$serial" ] || [ "$(name_of "$serial")" != "$avd" ] || "$adb" -s "$serial" emu kill >/dev/null' EXIT
  for _ in $(seq 120); do
    find_emulator && [ "$("$adb" -s "$serial" shell getprop sys.boot_completed | tr -d '\r')" = 1 ] && break
    sleep 1
  done
  [ -n "$serial" ] || { echo "The emulator $avd does not start" >&2; exit 1; }
fi

opens() {
  "$adb" -s "$serial" shell am start -W -n "$app/.MainActivity" >/dev/null
  for _ in $(seq 20); do
    sleep 1
    "$adb" -s "$serial" exec-out uiautomator dump /dev/tty 2>/dev/null | grep -q 'Start workout' && return
  done
  echo "RepLog does not open with $1" >&2
  return 1
}

"$adb" -s "$serial" shell input keyevent KEYCODE_WAKEUP
"$adb" -s "$serial" shell wm dismiss-keyguard
# Asked again, since another emulator can have taken the port.
[ "$(name_of "$serial")" = "$avd" ] || { echo "$serial is not the emulator $avd, so nothing was removed" >&2; exit 1; }
"$adb" -s "$serial" uninstall "$app" >/dev/null 2>&1 || true
if [ -n "$last" ]; then
  "$adb" -s "$serial" install "$last"
  opens "$last"
fi
"$adb" -s "$serial" install -r "$new"
opens "$new"
echo "RepLog opens with $new"
