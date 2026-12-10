#!/usr/bin/env bash
# One APK of the F-Droid recipe, built on a GitHub runner as F-Droid builds it: F-Droid's
# buildserver image ($IMAGE), pulled and its digest logged, runs scripts/fdroid-build-apk.sh with
# the repository read-only. For the release's F-Droid builds and their rehearsal on pull requests
# (.github/workflows/release-production.yml, ci.yml), whose run shows the results as annotations:
# the versions the build installed and the APK's SHA-256, or the errors of a failed build.
#
# Usage, on a GitHub runner, from the repository's root, with IMAGE set:
#   scripts/fdroid-ci-build.sh <recipe directory> <versionCode> <output directory> [<commit>]
# DOCKER_NETWORK, optional: the Docker network the build's container is on, instead of Docker's
# default one (the rehearsal's second build: a build that depends on its machine's address shows).
set -euo pipefail

if [ "$#" -ne 3 ] && [ "$#" -ne 4 ]; then
  echo "Usage: $0 <recipe directory> <versionCode> <output directory> [<commit>]" >&2
  exit 2
fi
RECIPE="$(cd "$1" && pwd)"
VERSION_CODE="$2"
mkdir -p "$3"
OUT="$(cd "$3" && pwd)"
COMMIT="${4:-}"
: "${IMAGE:?IMAGE must name the F-Droid buildserver image.}"
NETWORK="${DOCKER_NETWORK:-}"
APK="ch.swissbitcoinpay.checkout_$VERSION_CODE.apk"
LOG="$(mktemp)"

# A workflow command's message, its lines escaped; an annotation holds 4096 characters.
message() {
  tr -d '\r' | tail -c 3800 | sed 's/%/%25/g' | awk '{ printf "%s%%0A", $0 }'
}

docker pull --quiet "$IMAGE"
digest="$(docker image inspect --format '{{index .RepoDigests 0}}' "$IMAGE")"
echo "F-Droid's buildserver image: $digest"

if ! docker run --rm ${NETWORK:+--network "$NETWORK"} \
  -v "$PWD:/source:ro" -v "$RECIPE:/recipe:ro" -v "$OUT:/out" "$IMAGE" \
  /source/scripts/fdroid-build-apk.sh /recipe "$VERSION_CODE" "/out/$APK" ${COMMIT:+"$COMMIT"} \
  2>&1 | tee "$LOG"; then
  echo "::error title=F-Droid APK $VERSION_CODE errors::$(grep -E 'What went wrong|FAILURE|BUILD FAILED|[Ee]rror|Exception|Killed|CRITICAL' "$LOG" | message)"
  echo "::error title=F-Droid APK $VERSION_CODE::$(grep -v '^[[:space:]]*$' "$LOG" | message)"
  exit 1
fi
summary="$(grep -E 'libbreez_sdk_spark_bindings\.so$|\.apk$|^(nodejs|npm|protobuf-compiler|libprotobuf-dev|openjdk-17-jdk-headless)[[:blank:]][0-9]|^IPv4 addresses of the build:' "$LOG" | sort -u)"
echo "::notice title=F-Droid APK $VERSION_CODE::$(printf '%s\n%s\n' "$digest" "$summary" | message)"
