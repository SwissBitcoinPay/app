#!/usr/bin/env bash
# Checks APKs of the F-Droid recipe as fdroiddata's CI checks a merge request's builds: its job
# "check apk" (gitlab.com/fdroid/fdroiddata, .gitlab-ci.yml), its before_script and script read
# from that file at FDROIDDATA_COMMIT (scripts/fdroid-pins.sh) and run as they are, with
# fdroidserver at FDROIDSERVER_COMMIT in place of master, in its image, in fdroiddata's checkout at
# that commit, where the recipe is the app's file and the APKs are the build's (tmp/). Among its
# checks: F-Droid's scanner on every class the APK's DEX files name (fdroidserver's scanner.py),
# critical when one is of a non-free library. Fails when the job fails, or when its report
# (codequality.json, copied into the output directory) holds a critical problem.
#
# Usage, as root in debian:trixie-slim:
#   scripts/fdroid-check-apk.sh <APK directory> <recipe directory> <output directory> \
#     [<signed APK directory>]
# The APKs are named as the build names them (ch.swissbitcoinpay.checkout_<versionCode>.apk). With
# our signed APKs, of the same names, each one is the build's binary, as fdroiddata's CI has it
# once the build's `binary` in the recipe gave the same APK (tmp/binaries/): the job then checks
# it, and the certificate it is signed with.
set -euo pipefail

if [ "$#" -ne 3 ] && [ "$#" -ne 4 ]; then
  echo "Usage: $0 <APK directory> <recipe directory> <output directory> [<signed APK directory>]" >&2
  exit 2
fi
APKS="$(cd "$1" && pwd)"
RECIPE="$(cd "$2" && pwd)"
mkdir -p "$3"
OUT="$(cd "$3" && pwd)"
SIGNED=""
if [ "$#" -eq 4 ]; then
  SIGNED="$(cd "$4" && pwd)"
fi
APP_ID="ch.swissbitcoinpay.checkout"

# shellcheck source=scripts/fdroid-pins.sh
source "$(dirname "$0")/fdroid-pins.sh"
WORK="$(mktemp -d)"
# No terminal to answer Debian's questions, as in fdroiddata's CI.
export DEBIAN_FRONTEND=noninteractive

# What reads the job: git and Python's YAML, both among the packages the job installs.
apt-get update
apt-get install -qy --no-install-recommends ca-certificates git python3-yaml

FDROIDDATA="$WORK/fdroiddata"
git clone --quiet --filter=blob:none --no-checkout https://gitlab.com/fdroid/fdroiddata.git \
  "$FDROIDDATA"
git -C "$FDROIDDATA" sparse-checkout set --no-cone /.gitlab-ci.yml /config.yml /config/
git -C "$FDROIDDATA" -c advice.detachedHead=false checkout --quiet "$FDROIDDATA_COMMIT"
[ "$(git -C "$FDROIDDATA" rev-parse HEAD)" = "$FDROIDDATA_COMMIT" ]
cd "$FDROIDDATA"
mkdir -p metadata tmp
cp "$RECIPE/metadata/$APP_ID.yml" metadata/
found=0
for apk in "$APKS"/"${APP_ID}"_*.apk; do
  [ -e "$apk" ] || continue
  cp "$apk" tmp/
  found=1
done
if [ "$found" = 0 ]; then
  echo "No APK of $APP_ID in $APKS." >&2
  exit 2
fi
if [ -n "$SIGNED" ]; then
  mkdir -p tmp/binaries
  for apk in tmp/"${APP_ID}"_*.apk; do
    name="$(basename "$apk" .apk)"
    cp "$SIGNED/$name.apk" "tmp/binaries/$name.binary.apk"
  done
fi

# The job's variables, before_script and script, its YAML anchors resolved, as one shell script.
python3 - "$FDROIDSERVER_COMMIT" > "$WORK/check-apk.sh" <<'PYTHON'
import shlex
import sys

import yaml

pinned = sys.argv[1]
with open(".gitlab-ci.yml", encoding="utf-8") as f:
    job = yaml.safe_load(f)["check apk"]


def commands(items):
    for item in items:
        if isinstance(item, list):
            yield from commands(item)
        else:
            yield item


pull = "git -C $fdroidserver pull origin master --ff-only"
lines = list(commands(job["before_script"])) + list(commands(job["script"]))
if lines.count(pull) != 1 or not any("fdroid scanner" in line for line in lines):
    sys.exit("fdroiddata's job check apk is not as this script expects.")
print("set -eo pipefail")
for name, value in job.get("variables", {}).items():
    print(f"export {name}={shlex.quote(str(value))}")
for line in lines:
    print(f"git -C $fdroidserver merge --ff-only {pinned}" if line == pull else line)
PYTHON

set +e
bash "$WORK/check-apk.sh"
status=$?
set -e
cp codequality.json "$OUT/"
critical="$(python3 -c '
import json, sys
report = json.load(open(sys.argv[1]))
for entry in report:
    if entry["severity"] == "critical":
        print(entry["description"])
' codequality.json)"
if [ -n "$critical" ]; then
  echo "Critical problems found by check apk:" >&2
  printf '%s\n' "$critical" >&2
  exit 1
fi
if [ "$status" -ne 0 ]; then
  echo "check apk failed ($status)." >&2
  exit "$status"
fi
echo "check apk: no critical problem."
