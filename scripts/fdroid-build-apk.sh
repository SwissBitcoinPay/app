#!/usr/bin/env bash
# Builds one APK of our F-Droid repository (fdroid/): the stores' production build, for one ABI,
# without EAS. FDROID_ABI changes three things only (app.config.ts): the ABI's native code, the
# versionCode, and the release left unsigned (plugins/unsigned-release), which the release signs
# with the F-Droid key (release-production.yml, fdroid-sign). Gradle runs with EAS's GRADLE_OPTS
# (eas.json). No secret: the production's public values come from the environment, as the web
# export gets them (release-production.yml, config).
#
# Usage, after `npm ci`, with ANDROID_HOME set:
#   scripts/fdroid-build-apk.sh <abi> <output directory>
# Env: EXPO_PUBLIC_BREEZ_API_KEY, PASSKEY_RP_ID, EXPO_PUBLIC_SATTLE_FEE_SPARK_ADDRESS,
#      EXPO_PUBLIC_GIT_COMMIT (required), EXPO_PUBLIC_OPEN_FOOD_FACTS_EMAIL (optional).
# Writes ch.swissbitcoinpay.checkout_<versionCode>.apk, unsigned, and R8's mapping of its code,
# ch.swissbitcoinpay.checkout_<versionCode>.mapping.txt, into the output directory. Fails when the
# APK holds a value of the machine that built it (scripts/fdroid-apk-fixed-values.js).
set -euo pipefail

if [ "$#" -ne 2 ]; then
  echo "Usage: $0 <abi> <output directory>" >&2
  exit 2
fi
: "${ANDROID_HOME:?Set ANDROID_HOME first}"
# Without its RP ID, the app could use no passkey; without the Breez API key, no wallet
# (src/lib/breez/config.ts); without the fees' address, it would take no fee (src/config/fees.ts).
for name in EXPO_PUBLIC_BREEZ_API_KEY PASSKEY_RP_ID EXPO_PUBLIC_SATTLE_FEE_SPARK_ADDRESS \
  EXPO_PUBLIC_GIT_COMMIT; do
  if [ -z "${!name:-}" ]; then
    echo "$name is not set." >&2
    exit 2
  fi
done
OUTPUT="$(realpath -m "$2")"
APP_ID="ch.swissbitcoinpay.checkout"
cd "$(dirname "$0")/.."

export APP_VARIANT=production
export FDROID_ABI="$1"
GRADLE_OPTS="$(node -p 'require("./eas.json").build.base.android.env.GRADLE_OPTS')"
export GRADLE_OPTS

# The native project from app.config.ts (android/ is not committed), then its release.
npx expo prebuild --platform android --clean --no-install
(cd android && ./gradlew :app:assembleRelease)

RELEASE="android/app/build/outputs/apk/release"
VERSION_CODE="$(node -p 'require(process.argv[1]).elements[0].versionCode' \
  "$PWD/$RELEASE/output-metadata.json")"
APK="$OUTPUT/${APP_ID}_$VERSION_CODE.apk"
mkdir -p "$OUTPUT"
cp "$RELEASE/app-release-unsigned.apk" "$APK"
cp android/app/build/outputs/mapping/release/mapping.txt \
  "$OUTPUT/${APP_ID}_$VERSION_CODE.mapping.txt"

# What a build would take from its machine, fixed in the APK (plugins/reproducible-build).
FIXED="$(mktemp -d)"
unzip -p "$APK" resources.arsc > "$FIXED/resources.arsc"
unzip -p "$APK" assets/app.manifest > "$FIXED/app.manifest"
node scripts/fdroid-apk-fixed-values.js "$FIXED/resources.arsc" "$FIXED/app.manifest"
sha256sum "$APK"
