#!/bin/bash
# Builds Kuteos and installs it on the first Android phone connected to this computer
# over USB or Wi-Fi debugging (see ../README.md). Unlike the iPhone app, an Android
# install does not expire after 7 days.
set -euo pipefail
cd "$(dirname "$0")/.."

if [ -z "${ANDROID_HOME:-}" ]; then
  for dir in "$HOME/Library/Android/sdk" "$HOME/Android/Sdk" "/opt/homebrew/share/android-commandlinetools"; do
    if [ -d "$dir" ]; then
      export ANDROID_HOME="$dir"
      break
    fi
  done
fi

if [ -n "${ANDROID_HOME:-}" ] && [ -d "$ANDROID_HOME/platform-tools" ]; then
  export PATH="$ANDROID_HOME/platform-tools:$PATH"
fi

if ! command -v adb >/dev/null 2>&1; then
  echo "adb wasn't found. Install Android Studio (or android-platform-tools), or download the built APK from GitHub Actions → Android app." >&2
  exit 1
fi

device=$(adb devices | awk 'NR > 1 && $2 == "device" { print $1; exit }')
if [ -z "$device" ]; then
  echo "No Android phone ready. Turn on USB debugging (or Wireless debugging), connect the phone, tap Allow, and try again." >&2
  exit 1
fi

npm run build
(cd android && ./gradlew assembleDebug -q)
apk=android/app/build/outputs/apk/debug/app-debug.apk
adb -s "$device" install -r "$apk" >/dev/null
adb -s "$device" shell am start -n com.kuteos.app/.MainActivity >/dev/null
echo "Kuteos is installed and open on the Android phone ($device)."
