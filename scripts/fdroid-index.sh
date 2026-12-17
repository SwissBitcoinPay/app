#!/usr/bin/env bash
# Writes our F-Droid repository's site (fdroid/README.md) from a version's signed APKs:
# fdroidserver's `fdroid update --nosign`, with Debian trixie's packages and fdroidserver at
# FDROIDSERVER_COMMIT (scripts/fdroid-pins.sh), on fdroid/'s configuration and app metadata with
# the production values written in: the repository's certificate (`repo_pubkey`,
# FDROID_REPO_PUBKEY) and the F-Droid signing certificate's SHA-256 (`AllowedAPKSigningKeys`,
# FDROID_SIGNING_CERT_SHA256). The app's texts and images are the store listing's
# (fastlane/metadata/android/), its changelog the file named after the highest versionCode.
# The indexes are left unsigned (entry.json, index-v1.json, index-v2.json): the release signs them
# where the repository's key is, without fdroidserver (release-production.yml, fdroid-sign-index).
# index.xml and its JAR, which today's clients do not read, are left out.
#
# Usage, as root in debian:trixie-slim, without any key:
#   scripts/fdroid-index.sh <signed APKs directory> <site directory>
# Writes the site: index.html (fdroid/index.html), and repo/: the APKs, the unsigned indexes, the
# listing's images and fdroidserver's page (repo/index.html, with the repository's QR code).
set -euo pipefail

if [ "$#" -ne 2 ]; then
  echo "Usage: $0 <signed APKs directory> <site directory>" >&2
  exit 2
fi
APKS="$(cd "$1" && pwd)"
SITE="$(realpath -m "$2")"
SOURCE="$(cd "$(dirname "$0")/.." && pwd)"
APP_ID="ch.swissbitcoinpay.checkout"
if ! [[ "${FDROID_REPO_PUBKEY:-}" =~ ^30([0-9a-f]{2})+$ ]]; then
  echo "FDROID_REPO_PUBKEY is not a certificate in hex." >&2
  exit 2
fi
if ! [[ "${FDROID_SIGNING_CERT_SHA256:-}" =~ ^[0-9a-f]{64}$ ]]; then
  echo "FDROID_SIGNING_CERT_SHA256 is not a SHA-256 certificate fingerprint." >&2
  exit 2
fi

# shellcheck source=scripts/fdroid-pins.sh
source "$SOURCE/scripts/fdroid-pins.sh"
install_fdroidserver

# fdroidserver's layout: config.yml, metadata/ (the app's file, its listing in metadata/<app id>/),
# repo/ (the APKs, the repository's icon in repo/icons/).
WORK="$(mktemp -d)"
cd "$WORK"
cp "$SOURCE/fdroid/config.yml" config.yml
printf 'repo_pubkey: %s\n' "$FDROID_REPO_PUBKEY" >> config.yml
mkdir -p metadata repo/icons
sed "s/@FDROID_SIGNING_CERT_SHA256@/$FDROID_SIGNING_CERT_SHA256/" \
  "$SOURCE/fdroid/metadata/$APP_ID.yml" > "metadata/$APP_ID.yml"
if grep -q '@[A-Z0-9_]*@' "metadata/$APP_ID.yml"; then
  echo "A placeholder is left in metadata/$APP_ID.yml." >&2
  exit 1
fi
cp -R "$SOURCE/fastlane/metadata/android" "metadata/$APP_ID"
cp "$SOURCE/assets/images/icon.png" repo/icons/icon.png
cp "$APKS"/*.apk repo/

fdroid update --nosign
rm -f repo/index.xml repo/index_unsigned.jar

mkdir -p "$SITE"
cp "$SOURCE/fdroid/index.html" "$SITE/index.html"
cp -R repo "$SITE/repo"
# The site goes to whoever owns its directory (the runner's user), who adds the signed indexes.
chown -R --reference="$SITE" "$SITE"
(cd "$SITE" && find . -type f -exec sha256sum {} + | sort -k 2)
