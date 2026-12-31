#!/bin/bash
# Installs a new APK over the last one on the test emulator, and checks that the app opens with both and keeps some
# hundred made-up sets. Without a last one, it is installed over itself.
# Usage: scripts/try-update.sh <new.apk> [last.apk]
# It removes RepLog from that emulator first. No other emulator or phone is touched.
set -euo pipefail
cd "$(dirname "$0")/.."
new=$1 last=${2:-$1}
# Always this one, whatever the environment says, since RepLog and its data are removed from it.
avd=replog
app=com.siddigz.replog
database=/data/data/$app/files/SQLite/replog.db
serial=
work=$(mktemp -d)
started=

tidy() {
  rm -r "$work"
  # By its name, since another emulator can have taken the port.
  [ -z "$started" ] || [ -z "$serial" ] || [ "$(name_of "$serial")" != "$avd" ] || "$adb" -s "$serial" emu kill >/dev/null
}
trap tidy EXIT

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
  started=yes
  for _ in $(seq 120); do
    find_emulator && [ "$("$adb" -s "$serial" shell getprop sys.boot_completed | tr -d '\r')" = 1 ] && break
    sleep 1
  done
  [ -n "$serial" ] || { echo "The emulator $avd does not start" >&2; exit 1; }
fi

opens() {
  "$adb" -s "$serial" shell am start -W -n "$app/.MainActivity" >/dev/null
  for _ in $(seq 20); do
    # Each time, since just after its start the emulator can still lock itself.
    "$adb" -s "$serial" shell "input keyevent KEYCODE_WAKEUP; wm dismiss-keyguard"
    sleep 1
    "$adb" -s "$serial" exec-out uiautomator dump /dev/tty 2>/dev/null | grep -q 'Start workout' && return
  done
  echo "RepLog does not open with $1" >&2
  return 1
}

# Asked again, since another emulator can have taken the port.
[ "$(name_of "$serial")" = "$avd" ] || { echo "$serial is not the emulator $avd, so nothing was removed" >&2; exit 1; }
"$adb" -s "$serial" uninstall "$app" >/dev/null 2>&1 || true

# Closes the app and copies its database here. The emulator allows that, a phone would not.
take_database() {
  "$adb" -s "$serial" shell am force-stop "$app"
  rm -f "$work"/*
  for end in '' -wal -shm; do
    "$adb" -s "$serial" pull "$database$end" "$work/" >/dev/null 2>&1 || true
  done
  [ -s "$work/replog.db" ] || { echo "The database could not be copied from $serial" >&2; return 1; }
}

# Asked again, since just after its start the emulator can refuse for a moment.
for try in $(seq 30); do
  "$adb" -s "$serial" root >/dev/null 2>&1 && break
  [ "$try" -lt 30 ] || { echo "$serial does not allow adb root" >&2; exit 1; }
  sleep 1
done
"$adb" -s "$serial" wait-for-device
"$adb" -s "$serial" install "$last"
opens "$last"
take_database
node scripts/updateData.ts fill "$work/replog.db"
owner=$("$adb" -s "$serial" shell stat -c %u:%g "$database" | tr -d '\r')
"$adb" -s "$serial" shell rm -f "$database-wal" "$database-shm"
"$adb" -s "$serial" push -q "$work/replog.db" "$database"
"$adb" -s "$serial" shell "chown $owner $database && restorecon $database" 2>/dev/null
opens "$last with the made-up sets"

"$adb" -s "$serial" install -r "$new"
opens "$new"
take_database
node scripts/updateData.ts check "$work/replog.db"
echo "RepLog opens with $new and has kept its data"
