#!/bin/bash
# Tests the plain rules in modules/rest, modules/trace and modules/widget without a phone. `npm run apk` must have made the android folder first.
set -euo pipefail
cd "$(dirname "$0")/../android"

export JAVA_HOME=${JAVA_HOME:-/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home}
export ANDROID_HOME=${ANDROID_HOME:-/opt/homebrew/share/android-commandlinetools}
export GRADLE_USER_HOME=$PWD/../.gradle-home ANDROID_USER_HOME=$PWD/../.android-home
export EXPO_NO_TELEMETRY=1 CI=1
./gradlew :rest:testDebugUnitTest :trace:testDebugUnitTest :widget:testDebugUnitTest --max-workers=4 --no-daemon --console=plain "$@"
