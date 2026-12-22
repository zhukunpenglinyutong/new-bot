#!/bin/sh
set -eu
app=${1:-build/ios/iphoneos/Runner.app}
case "${2:-standard}" in
  offline)
    for resource in Qwen.gguf Qwen-LICENSE.txt llama-LICENSE.txt; do
      test -s "$app/$resource" && cmp "build/qwen/resources/$resource" "$app/$resource" || {
        echo "Rebuild the offline app with the verified model and both licenses." >&2
        exit 1
      }
    done
    ;;
  standard)
    for resource in Qwen.gguf Qwen-LICENSE.txt llama-LICENSE.txt; do
      if [ -e "$app/$resource" ]; then
        echo "Keep offline resources out of the standard app. Use a separate build directory." >&2
        exit 1
      fi
    done
    ;;
  *) echo "Choose standard or offline for the second argument." >&2; exit 1 ;;
esac
plutil -lint "$app/Info.plist"
for key in NSCameraUsageDescription NSLocalNetworkUsageDescription; do
  for locale in en zh-Hans; do
    expected=$(plutil -extract "$key" raw -o - "ios/Flutter/permissions/$locale.lproj/InfoPlist.strings")
    actual=$(plutil -extract "$key" raw -o - "$app/$locale.lproj/InfoPlist.strings")
    if [ -z "$expected" ] || [ "$actual" != "$expected" ]; then
      echo "Regenerate the $locale permission text for $key with dart tool/localize.dart." >&2
      exit 1
    fi
    if [ "$locale" = en ]; then
      test "$(plutil -extract "$key" raw -o - "$app/Info.plist")" = "$expected"
    fi
  done
done
for key in NSBonjourServices NSAppTransportSecurity; do
  if plutil -extract "$key" xml1 -o - "$app/Info.plist" >/dev/null 2>&1; then
    echo "Remove $key from the iPhone release. Use the confirmed address over HTTPS." >&2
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
