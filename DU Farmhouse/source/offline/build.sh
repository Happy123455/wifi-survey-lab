#!/bin/bash
set -eu
cd "$(dirname "$0")"
../../../android/gradlew --offline -p "$PWD" :app:assembleRelease
K="$HOME/.android/wifi-survey-lab-release"
B="$HOME/Library/Android/sdk/build-tools/35.0.0"
APK=../../Share/DU-Farmhouse-Offline.apk
"$B/apksigner" sign --ks "$K/signing.p12" --ks-pass "file:$K/store.pass" --v4-signing-enabled false --out "$APK" app/build/outputs/apk/release/app-release-unsigned.apk
"$B/apksigner" verify -v "$APK"
"$B/aapt" dump permissions "$APK"
unzip -p "$APK" assets/index.html | cmp - ../../Share/DU-Farmhouse-DGPS.html
