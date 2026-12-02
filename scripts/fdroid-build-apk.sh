#!/usr/bin/env bash
# Builds one APK of the F-Droid recipe (fdroid/, written by scripts/fdroid-recipe.js) as F-Droid
# builds it: fdroidserver's `fdroid build --on-server`, in F-Droid's buildserver image, at its
# paths, the steps of fdroiddata's own CI job "fdroid build" (gitlab.com/fdroid/fdroiddata,
# .gitlab-ci.yml). The APK is unsigned: the same bytes as F-Droid's build of that recipe, which
# publishes ours once our signature is copied onto its build (reproducible builds).
#
# Usage, as root in registry.gitlab.com/fdroid/fdroidserver:buildserver-trixie:
#   scripts/fdroid-build-apk.sh <recipe directory> <versionCode> <output APK>
set -euo pipefail

if [ "$#" -ne 3 ]; then
  echo "Usage: $0 <recipe directory> <versionCode> <output APK>" >&2
  exit 2
fi
RECIPE="$(cd "$1" && pwd)"
VERSION_CODE="$2"
OUTPUT="$(realpath -m "$3")"
APP_ID="ch.swissbitcoinpay.checkout"

# The commits fdroiddata's CI pins: fdroidserver, and the buildserver's git configuration; and
# fdroiddata's, whose git checks that configuration reads (config/*.skipList), and whose rustup
# srclib fdroid/srclibs/rustup.yml copies.
FDROIDSERVER_COMMIT="a35fdfddd9c66823987a410566a6101186e39c84"
BOOTSTRAP_COMMIT="b33507043e6750065745dd2d8c35d3bb5c633c11"
FDROIDDATA_COMMIT="49f44c22342b54c63643de8a36642a0e68d1b17c"

# The image's environment: home_vagrant, fdroidserver, ANDROID_HOME.
# shellcheck disable=SC1091
source /etc/profile.d/bsenv.sh
: "${home_vagrant:?}" "${fdroidserver:?}"

apt-get update
apt-get install -y sudo
# As the production buildserver (fdroiddata's CI).
sdkmanager "platform-tools" "build-tools;31.0.0"

clone_at() {
  rm -rf "$2"
  git clone --quiet "$1" "$2"
  git -C "$2" config transfer.fsckObjects true
  git -C "$2" -c advice.detachedHead=false checkout --quiet "$3"
  [ "$(git -C "$2" rev-parse HEAD)" = "$3" ]
}
clone_at https://gitlab.com/fdroid/fdroidserver.git "$fdroidserver" "$FDROIDSERVER_COMMIT"
BOOTSTRAP="$(mktemp -d)/fdroid-bootstrap-buildserver"
clone_at https://gitlab.com/fdroid/fdroid-bootstrap-buildserver.git "$BOOTSTRAP" "$BOOTSTRAP_COMMIT"
# fdroiddata's config/ only, where the build's user reads it.
FDROIDDATA="/opt/fdroiddata"
rm -rf "$FDROIDDATA"
git clone --quiet --filter=blob:none --no-checkout https://gitlab.com/fdroid/fdroiddata.git \
  "$FDROIDDATA"
git -C "$FDROIDDATA" sparse-checkout set config
git -C "$FDROIDDATA" -c advice.detachedHead=false checkout --quiet "$FDROIDDATA_COMMIT"
[ "$(git -C "$FDROIDDATA" rev-parse HEAD)" = "$FDROIDDATA_COMMIT" ]
chown -R vagrant "$FDROIDDATA"

# fdroiddata's layout in the buildserver's home: the recipe, its source libraries.
for dir in build logs tmp unsigned metadata srclibs .android .gradle; do
  mkdir -p "$home_vagrant/$dir"
done
# Without its Binaries: this build makes the APK F-Droid's build of the recipe is compared to
# (scripts/fdroid-verify-apk.sh compares the same way, once it is signed).
grep -v '^Binaries: ' "$RECIPE/metadata/$APP_ID.yml" > "$home_vagrant/metadata/$APP_ID.yml"
cp "$RECIPE"/srclibs/*.yml "$home_vagrant/srclibs/"
chown -R vagrant "$home_vagrant"
sysctl fs.inotify.max_user_watches=524288 || true

export GRADLE_USER_HOME="$home_vagrant/.gradle"
fdroid() {
  sudo --preserve-env --user vagrant \
    env PATH="$fdroidserver:$(sudo --user vagrant -i printenv PATH)" \
    env PYTHONPATH="$fdroidserver:$fdroidserver/examples" \
    env PYTHONUNBUFFERED=true \
    env HOME="$home_vagrant" \
    fdroid "$@"
}

cd "$home_vagrant"
# The production buildserver's git configuration, for fetching the sources only.
cp "$BOOTSTRAP/roles/production_hardening/files/gitconfig" "$home_vagrant/.gitconfig"
ln -s "$FDROIDDATA" "$home_vagrant/fdroiddata"
fdroid fetchsrclibs "$APP_ID:$VERSION_CODE" --verbose
rm "$home_vagrant/fdroiddata" "$home_vagrant/.gitconfig"
# `--on-server` runs the recipe's sudo commands, then removes sudo; CI is unset as fdroiddata's CI
# does. `--test` writes the APK into tmp/.
(unset CI && fdroid build --verbose --test --refresh-scanner --on-server --no-tarball \
  "$APP_ID:$VERSION_CODE")

mkdir -p "$(dirname "$OUTPUT")"
cp "$home_vagrant/tmp/${APP_ID}_${VERSION_CODE}.apk" "$OUTPUT"
sha256sum "$OUTPUT"
