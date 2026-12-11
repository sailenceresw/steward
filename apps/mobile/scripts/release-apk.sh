#!/usr/bin/env bash
# Release APK for a judge's arm64 phone. JS is minified by Hermes. Native code is
# R8-shrunk and only arm64-v8a is packaged, so this is far smaller than a debug APK.
# The Expo prebuild release type is signed with the debug keystore so the file
# installs without a private upload key. Do not ship that key to the dApp Store.
set -euo pipefail
cd "$(dirname "$0")/.."
# Release bundles bake this in. Local `expo start` does not run this script, so dev stays on
# http://10.0.2.2:8787 unless EXPO_PUBLIC_STEWARD_API_URL is already set. Settings can still override.
export EXPO_PUBLIC_STEWARD_API_URL="${EXPO_PUBLIC_STEWARD_API_URL:-https://steward-api-avmj.onrender.com}"
# Copy the backtest headline from the web's results file, so the Settings card matches it.
node scripts/backtest-summary.cjs
if [[ ! -d android ]]; then
  npx expo prebuild -p android --no-install
fi
cd android
./gradlew assembleRelease \
  -PreactNativeArchitectures=arm64-v8a \
  -Pandroid.enableMinifyInReleaseBuilds=true \
  -Pandroid.enableShrinkResourcesInReleaseBuilds=true
APK=app/build/outputs/apk/release/app-release.apk
ls -lh "$APK"
echo "Release APK: $(pwd)/$APK"
