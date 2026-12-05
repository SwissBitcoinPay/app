#!/usr/bin/env bash
# Checks F-Droid recipes as written by scripts/fdroid-recipe.js as fdroiddata's CI checks a merge
# request: its jobs "fdroid lint" and "fdroid rewritemeta" (gitlab.com/fdroid/fdroiddata,
# .gitlab-ci.yml, at FDROIDDATA_COMMIT: scripts/fdroid-pins.sh), line by line, in their image,
# with their Debian packages and fdroidserver (at FDROIDSERVER_COMMIT), in fdroiddata's checkout at
# that commit, where each recipe's file for the app and its srclib breez-spark-sdk take their
# place. A recipe passes when `fdroid lint` prints nothing and exits with 0, and `fdroid
# rewritemeta` changes nothing. Every recipe is checked; the script fails if one does not pass.
#
# Usage, as root in debian:trixie-slim:
#   scripts/fdroid-check-recipe.sh <recipe directory>...
set -euo pipefail

if [ "$#" -lt 1 ]; then
  echo "Usage: $0 <recipe directory>..." >&2
  exit 2
fi
RECIPES=()
for recipe in "$@"; do
  RECIPES+=("$(cd "$recipe" && pwd)")
done
APP_ID="ch.swissbitcoinpay.checkout"

# shellcheck source=scripts/fdroid-pins.sh
source "$(dirname "$0")/fdroid-pins.sh"
WORK="$(mktemp -d)"
# No terminal to answer Debian's questions, as in fdroiddata's CI.
export DEBIAN_FRONTEND=noninteractive

# .install_fdroid_server_deb
apt-get --allow-releaseinfo-change update
apt-get -qy dist-upgrade
echo "locales locales/locales_to_be_generated multiselect en_US.UTF-8 UTF-8" | debconf-set-selections
apt-get install -qy --no-install-recommends fdroidserver apksigner mercurial git git-svn brz \
  python3-launchpadlib locales curl

# .install_fdroid_server: its pinned commit, then master, here at FDROIDSERVER_COMMIT.
export fdroidserver="$WORK/fdroidserver"
rm -rf "$fdroidserver"
git clone --shallow-since=2026-07-13 https://gitlab.com/fdroid/fdroidserver.git "$fdroidserver"
git -C "$fdroidserver" config transfer.fsckObjects true
git -C "$fdroidserver" checkout -B master a35fdfddd9c66823987a410566a6101186e39c84
git -C "$fdroidserver" merge --ff-only "$FDROIDSERVER_COMMIT"
[ "$(git -C "$fdroidserver" rev-parse HEAD)" = "$FDROIDSERVER_COMMIT" ]
export PATH="$fdroidserver:$PATH"
export PYTHONPATH="$fdroidserver:$fdroidserver/examples"
export PYTHONUNBUFFERED=true
# avoid error from the env var in config.yml
export serverwebroot=/tmp

echo "Debian packages of the checks:"
dpkg-query -W fdroidserver python3-ruamel.yaml python3-yaml

# fdroiddata at FDROIDDATA_COMMIT: what the jobs read.
FDROIDDATA="$WORK/fdroiddata"
git clone --quiet --filter=blob:none --no-checkout https://gitlab.com/fdroid/fdroiddata.git \
  "$FDROIDDATA"
git -C "$FDROIDDATA" sparse-checkout set --no-cone /config.yml /config/ /srclibs/ \
  "/metadata/$APP_ID.yml" "/metadata/$APP_ID/"
git -C "$FDROIDDATA" -c advice.detachedHead=false checkout --quiet "$FDROIDDATA_COMMIT"
[ "$(git -C "$FDROIDDATA" rev-parse HEAD)" = "$FDROIDDATA_COMMIT" ]
cd "$FDROIDDATA"

failed=0
for recipe in "${RECIPES[@]}"; do
  echo "Checking $recipe"
  git reset --quiet --hard
  git clean -fdq
  cp "$recipe/metadata/$APP_ID.yml" metadata/
  cp "$recipe/srclibs/breez-spark-sdk.yml" srclibs/
  # Staged: `git diff` then shows rewritemeta's changes only.
  git add metadata srclibs
  # The apps .get_changed_apps finds: the app's file is the one the merge request changes.
  CHANGED="$APP_ID"

  # "fdroid lint"
  chown -R "$(whoami)" .
  if ! lint="$(fdroid lint "$CHANGED")" || [ -n "$lint" ]; then
    printf '%s\n' "$lint"
    echo "fdroid lint: $recipe does not pass." >&2
    failed=1
  fi

  # "fdroid rewritemeta"
  fdroid rewritemeta "$CHANGED"
  git diff --exit-code > /dev/null || {
    printf "\nThese are the formatting issues:\n"
    git --no-pager diff --ws-error-highlight=all | sed -e 's/\r/^M/'
    echo "fdroid rewritemeta: $recipe does not pass." >&2
    failed=1
  }
done
exit "$failed"
