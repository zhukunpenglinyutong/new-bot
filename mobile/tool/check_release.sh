#!/bin/sh
set -eu
app=build/ios/iphoneos/Runner.app
plutil -lint "$app/Info.plist"
for key in NSCameraUsageDescription NSLocalNetworkUsageDescription NSBonjourServices NSAppTransportSecurity; do
  if plutil -extract "$key" xml1 -o - "$app/Info.plist" >/dev/null 2>&1; then
    echo "Remove $key from the offline iPhone release." >&2
    exit 1
  fi
done
for binary in "$app/Runner" "$app/Frameworks/App.framework/App"; do
  test -s "$binary"
  if LC_ALL=C grep -aEq 'IntegrationTestPlugin|plugins.flutter.io/integration_test|DemoStrings|Computer A|Computer B' "$binary"; then
    echo "Keep test plugins and demo data out of $binary. Build lib/main.dart with test code in the UI test target." >&2
    exit 1
  fi
done
