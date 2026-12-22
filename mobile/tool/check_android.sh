#!/bin/sh
set -eu
apk="${1:-build/app/outputs/flutter-apk/app-release.apk}"
tools="${ANDROID_HOME:-$HOME/Library/Android/sdk}/build-tools/36.0.0"
test -s "$apk"
info=$("$tools/aapt" dump badging "$apk")
echo "$info" | grep "^package: name='com.nengyongbot.dev.new_bot_mobile'"
echo "$info" | grep "^sdkVersion:'26'"
echo "$info" | grep "^targetSdkVersion:'36'"
echo "$info" | grep "^application-label:'New Bot'"
if echo "$info" | grep 'application-debuggable'; then
  echo 'Build the Android app with --release.'
  exit 1
fi
permissions=$(echo "$info" | awk -F"'" '/^uses-permission/ {print $2}')
echo "$permissions" | grep -Fx 'android.permission.INTERNET'
if echo "$permissions" | grep -Fxv \
    -e android.permission.INTERNET \
    -e android.permission.ACCESS_NETWORK_STATE \
    -e com.google.android.apps.aicore.service.BIND_SERVICE \
    -e com.nengyongbot.dev.new_bot_mobile.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION; then
  echo 'Review new permissions in the merged manifest and update the mobile privacy notes.'
  exit 1
fi
manifest=$("$tools/aapt" dump xmltree "$apk" AndroidManifest.xml)
echo "$manifest" | grep 'android:dataExtractionRules('
for attribute in allowBackup fullBackupContent usesCleartextTraffic; do
  echo "$manifest" | grep "android:$attribute(.*=(type 0x12)0x0"
done
list=$(unzip -Z1 "$apk")
echo "$list" | grep '^lib/arm64-v8a/libapp.so$'
echo "$list" | grep -i '^lib/arm64-v8a/.*sqlite.*so$'
if echo "$list" | grep -Ei '\.jks$|\.keystore$|\.p12$|\.db$|\.dart$|^assets/.*demo'; then
  echo 'Remove credentials, test sources and app data from the APK.'
  exit 1
fi
if unzip -p "$apk" lib/arm64-v8a/libapp.so | LC_ALL=C grep -aEq 'DemoStrings|Computer A|Computer B'; then
  echo 'Build the release from lib/main.dart, with no demo content.'
  exit 1
fi
unzip -tq "$apk"
