#!/bin/bash
# Builds Kuteos and installs it on the iPhone connected to this Mac, by cable or over
# Wi-Fi once Xcode has paired them (see ../README.md). Run it again every 7 days: a free
# Apple account signs the app for a week at a time.
set -euo pipefail
cd "$(dirname "$0")/.."
export DEVELOPER_DIR="${DEVELOPER_DIR:-/Applications/Xcode.app/Contents/Developer}"
if [ ! -d "$DEVELOPER_DIR" ]; then
  echo "Xcode isn't installed: get it from the Mac App Store first." >&2
  exit 1
fi

# The Apple team that signs the app, kept out of git in ios/local.xcconfig.
if [ ! -f ios/local.xcconfig ]; then
  team=$(defaults read com.apple.dt.Xcode IDEProvisioningTeamByIdentifier 2>/dev/null |
    awk -F'= ' '/teamID/ { gsub(/[";]/, "", $2); print $2; exit }')
  if [ -z "$team" ]; then
    echo "Add your Apple account in Xcode first: Xcode → Settings → Accounts → +." >&2
    exit 1
  fi
  printf '// Kept out of git. The Apple team that signs the iPhone app on this Mac.\nDEVELOPMENT_TEAM = %s\n' "$team" > ios/local.xcconfig
fi

# The first iPhone that is connected or available over Wi-Fi (unlocked, with Developer Mode on).
device=$(xcrun devicectl list devices 2>/dev/null |
  awk '/iPhone/ && (/ connected/ || /available \(paired\)/) { for (i = 1; i <= NF; i++) if ($i ~ /^[0-9A-F]{8}-[0-9A-F]{16}$/) { print $i; exit } }')
if [ -z "$device" ]; then
  echo "No iPhone found. Connect it with a cable, unlock it and try again." >&2
  exit 1
fi

npm run build
xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Debug \
  -destination "id=$device" -derivedDataPath ios/App/build/DerivedData \
  -allowProvisioningUpdates -allowProvisioningDeviceRegistration -quiet build
app=ios/App/build/DerivedData/Build/Products/Debug-iphoneos/App.app
xcrun devicectl device install app --device "$device" "$app" >/dev/null
bundle=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Info.plist")
if xcrun devicectl device process launch --device "$device" "$bundle" >/dev/null 2>&1; then
  echo "Kuteos is installed and open on the iPhone."
else
  echo "Kuteos is installed. If it won't open: Settings → General → VPN & Device Management → your Apple account → Trust."
fi
