#!/usr/bin/env bash
# Builds one APK of the F-Droid recipe (fdroid/, written by scripts/fdroid-recipe.js) as F-Droid
# builds it: fdroidserver's `fdroid build --on-server`, in F-Droid's buildserver image, at its
# paths, the steps of fdroiddata's own CI job "fdroid build" (gitlab.com/fdroid/fdroiddata,
# .gitlab-ci.yml, at FDROIDDATA_COMMIT: scripts/fdroid-pins.sh), in its order. The APK is
# unsigned: the same bytes as F-Droid's build of that recipe, which publishes ours once our
# signature is copied onto its build (reproducible builds).
#
# Usage, as root in registry.gitlab.com/fdroid/fdroidserver:buildserver-trixie:
#   scripts/fdroid-build-apk.sh <recipe directory> <versionCode> <output APK> [<commit>]
# <commit>: built in place of the recipe's `commit` (a tag that does not exist yet), for a
# rehearsal of the recipe on a pull request's commit only; the release never passes one.
set -euo pipefail

if [ "$#" -ne 3 ] && [ "$#" -ne 4 ]; then
  echo "Usage: $0 <recipe directory> <versionCode> <output APK> [<commit>]" >&2
  exit 2
fi
RECIPE="$(cd "$1" && pwd)"
VERSION_CODE="$2"
OUTPUT="$(realpath -m "$3")"
COMMIT="${4:-}"
APP_ID="ch.swissbitcoinpay.checkout"
if [ -n "$COMMIT" ] && ! [[ "$COMMIT" =~ ^[0-9a-f]{40}$ ]]; then
  echo "The commit to build is not a full commit id: $COMMIT" >&2
  exit 2
fi

# shellcheck source=scripts/fdroid-pins.sh
source "$(dirname "$0")/fdroid-pins.sh"

# The container's addresses, which a build that is not reproducible would write into the APK
# (the rehearsal builds twice, on two networks: .github/workflows/ci.yml).
addresses="$({ getent ahostsv4 "$(cat /etc/hostname)" || true; } | awk '{ print $1 }' | sort -u | tr '\n' ' ')"
echo "IPv4 addresses of the build: ${addresses:-unknown}"

# The image's environment: home_vagrant, fdroidserver, ANDROID_HOME.
# shellcheck disable=SC1091
source /etc/profile.d/bsenv.sh
: "${home_vagrant:?}" "${fdroidserver:?}"

apt-get update
apt-get dist-upgrade

# As the production buildserver.
sdkmanager "platform-tools" "build-tools;31.0.0"

clone_at() {
  rm -rf "$2"
  git clone --quiet "$1" "$2"
  git -C "$2" config transfer.fsckObjects true
  git -C "$2" -c advice.detachedHead=false checkout --quiet "$3"
  [ "$(git -C "$2" rev-parse HEAD)" = "$3" ]
}
# fdroidserver: fdroiddata's CI pins a commit and then pulls master; here, master at a fixed commit
# (scripts/fdroid-pins.sh), the same for both builds of a recipe and for F-Droid's checks of it.
clone_at https://gitlab.com/fdroid/fdroidserver.git "$fdroidserver" "$FDROIDSERVER_COMMIT"

# Gradle's checksums, as fdroiddata's CI: the `gradle` of the recipe's build is gradlew-fdroid,
# which downloads the Gradle the project's wrapper names and checks it against them.
git -C "$home_vagrant/gradlew-fdroid" pull

# The production buildserver's git configuration, for fetching the sources only.
BOOTSTRAP="$(mktemp -d)/fdroid-bootstrap-buildserver"
clone_at https://gitlab.com/fdroid/fdroid-bootstrap-buildserver.git "$BOOTSTRAP" "$BOOTSTRAP_COMMIT"
# fdroiddata's config/ only, where the build's user reads it (config/*.skipList).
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
# Without the app's Binaries field nor any build's binary (each key and its value's lines), which
# would have `fdroid build` download a reference APK and compare its build with it: this build
# makes the APK F-Droid's build of the recipe is compared to (scripts/fdroid-verify-apk.sh compares
# the same way, once it is signed). For a rehearsal, at the commit given.
awk -v commit="$COMMIT" '
  /^Binaries:/ { skip = "app"; next }
  skip == "app" && /^ / { next }
  /^    binary:/ { skip = "build"; next }
  skip == "build" && /^      / { next }
  { skip = "" }
  commit != "" && /^    commit: / { print "    commit: " commit; next }
  { print }
' "$RECIPE/metadata/$APP_ID.yml" > "$home_vagrant/metadata/$APP_ID.yml"
if grep -qE '^Binaries|^ +binary:' "$home_vagrant/metadata/$APP_ID.yml"; then
  echo "The recipe's Binaries field or a build's binary is still there." >&2
  exit 1
fi
cp "$RECIPE"/srclibs/*.yml "$home_vagrant/srclibs/"
chown -R vagrant "$home_vagrant"
# Some builds need to track a lot of files; some runners do not let it be set.
sysctl fs.inotify.max_user_watches=524288 || true

export GRADLE_USER_HOME="$home_vagrant/.gradle"
# Each `fdroid build --on-server` expects sudo, then uninstalls it.
fdroid() {
  sudo --preserve-env --user vagrant \
    env PATH="$fdroidserver:$(sudo --user vagrant -i printenv PATH)" \
    env PYTHONPATH="$fdroidserver:$fdroidserver/examples" \
    env PYTHONUNBUFFERED=true \
    env HOME="$home_vagrant" \
    fdroid "$@"
}

# The build's own steps, as fdroiddata's CI runs them for each build.
apt-get install sudo
apt-get install -y openjdk-21-jdk-headless
update-alternatives --set java /usr/lib/jvm/java-21-openjdk-amd64/bin/java
cd "$home_vagrant"
cp "$BOOTSTRAP/roles/production_hardening/files/gitconfig" "$home_vagrant/.gitconfig"
ln -s "$FDROIDDATA" "$home_vagrant/fdroiddata"
fdroid fetchsrclibs "$APP_ID:$VERSION_CODE" --verbose
rm "$home_vagrant/fdroiddata" "$home_vagrant/.gitconfig"
# CI is unset as fdroiddata's CI does. `--test` writes the APK into tmp/.
(unset CI && fdroid build --verbose --test --refresh-scanner --on-server --no-tarball \
  "$APP_ID:$VERSION_CODE")
# fdroiddata's CI then signs the APK with a throwaway key, and runs `fdroid publish` with its test
# keystore, for its own reports and caches: not steps of the build (scripts/fdroid-check-apk.sh
# repeats its job "check apk" on the APK).

mkdir -p "$(dirname "$OUTPUT")"
cp "$home_vagrant/tmp/${APP_ID}_${VERSION_CODE}.apk" "$OUTPUT"
# What the recipe's sudo commands installed (Debian moves forky on: fdroid/README.md).
echo "Debian packages of the build:"
dpkg-query -W nodejs npm protobuf-compiler libprotobuf-dev openjdk-17-jdk-headless
sha256sum "$OUTPUT"
