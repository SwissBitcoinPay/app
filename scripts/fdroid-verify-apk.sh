#!/usr/bin/env bash
# Checks our signed F-Droid APKs as F-Droid checks them before it publishes them in place of its
# own build of the recipe (fdroidserver, build.py: the build's `binary`, or else `Binaries`): our
# signature, copied onto the unsigned APK of the same build, must verify (common.verify_apks,
# apksigcopier), and its certificate must be the one the recipe allows (AllowedAPKSigningKeys).
# Each APK has its versionCode's name here; on the release, its ABI's (fdroid-publish).
#
# Usage, in registry.gitlab.com/fdroid/fdroidserver:buildserver-trixie:
#   scripts/fdroid-verify-apk.sh <signed APKs directory> <unsigned APKs directory> <certificate SHA-256>
# Each signed APK is compared to the unsigned APK of the same name.
set -euo pipefail

if [ "$#" -ne 3 ]; then
  echo "Usage: $0 <signed APKs directory> <unsigned APKs directory> <certificate SHA-256>" >&2
  exit 2
fi
SIGNED="$(cd "$1" && pwd)"
UNSIGNED="$(cd "$2" && pwd)"
CERTIFICATE="$3"

# fdroidserver at the commit scripts/fdroid-build-apk.sh builds with.
# shellcheck source=scripts/fdroid-pins.sh
source "$(dirname "$0")/fdroid-pins.sh"
FDROIDSERVER="$(mktemp -d)/fdroidserver"
git clone --quiet https://gitlab.com/fdroid/fdroidserver.git "$FDROIDSERVER"
git -C "$FDROIDSERVER" -c advice.detachedHead=false checkout --quiet "$FDROIDSERVER_COMMIT"
[ "$(git -C "$FDROIDSERVER" rev-parse HEAD)" = "$FDROIDSERVER_COMMIT" ]

cd "$(mktemp -d)"
PYTHONPATH="$FDROIDSERVER" python3 - "$SIGNED" "$UNSIGNED" "$CERTIFICATE" <<'PYTHON'
import os
import sys
import tempfile

from fdroidserver import common

signed_dir, unsigned_dir, certificate = sys.argv[1:]
common.config = common.read_config()
signed = sorted(name for name in os.listdir(signed_dir) if name.endswith(".apk"))
unsigned = sorted(name for name in os.listdir(unsigned_dir) if name.endswith(".apk"))
if not signed or signed != unsigned:
    sys.exit(f"Signed APKs {signed} do not match the unsigned APKs {unsigned}.")
for name in signed:
    signed_apk = os.path.join(signed_dir, name)
    with tempfile.TemporaryDirectory() as tmp:
        failure = common.verify_apks(signed_apk, os.path.join(unsigned_dir, name), tmp)
    if failure:
        sys.exit(f"{name}: our signature does not carry over to the unsigned build: {failure}")
    used = common.apk_signer_fingerprint(signed_apk)
    if used != certificate:
        sys.exit(f"{name}: signed by {used}, not by {certificate}.")
    print(f"{name}: verified, signed by {used}.")
PYTHON
