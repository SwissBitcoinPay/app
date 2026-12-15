#!/usr/bin/env bash
# Checks APKs of the F-Droid recipe as fdroiddata's CI checks a merge request's builds: its job
# "check apk" (gitlab.com/fdroid/fdroiddata, .gitlab-ci.yml), its before_script and script read
# from that file at FDROIDDATA_COMMIT (scripts/fdroid-pins.sh) and run as they are, with
# fdroidserver at FDROIDSERVER_COMMIT in place of master, in its image, in fdroiddata's checkout at
# that commit, where the recipe is the app's file and the APKs are the build's (tmp/). Among its
# checks: F-Droid's scanner on every class the APK's DEX files name (fdroidserver's scanner.py),
# critical when one is of a non-free library. Fails when the job fails, or when its report
# (codequality.json, copied into the output directory) holds a critical problem, and before it runs
# when an APK holds a class of Stripe's SDK, which only the stores' build has.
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

# No class of Stripe's Terminal SDK nor of its React Native module (bank card payments, the stores'
# build only: scripts/fdroid-prepare.js leaves them out), whether or not F-Droid's scanner knows
# them: every type the APK's DEX files name (their type_ids), defined or only referred to.
python3 - "$APKS"/"${APP_ID}"_*.apk <<'PYTHON'
import os
import re
import struct
import sys
import zipfile

REFUSED = (b"Lcom/stripe/", b"Lcom/stripeterminalreactnative/")


def uleb128_end(data, at):
    while data[at] & 0x80:
        at += 1
    return at + 1


def type_names(dex):
    if dex[:4] != b"dex\n":
        raise ValueError("not a DEX file")
    _, string_ids_off, type_ids_size, type_ids_off = struct.unpack_from("<4I", dex, 0x38)
    for index in range(type_ids_size):
        (string_index,) = struct.unpack_from("<I", dex, type_ids_off + 4 * index)
        (data_off,) = struct.unpack_from("<I", dex, string_ids_off + 4 * string_index)
        start = uleb128_end(dex, data_off)
        yield dex[start : dex.index(b"\0", start)]


found = []
for apk in sys.argv[1:]:
    with zipfile.ZipFile(apk) as archive:
        dexes = [name for name in archive.namelist() if re.fullmatch(r"classes\d*\.dex", name)]
        if not dexes:
            sys.exit(f"{os.path.basename(apk)}: no DEX file.")
        for name in dexes:
            for type_name in type_names(archive.read(name)):
                if type_name.startswith(REFUSED):
                    text = type_name.decode(errors="replace")
                    found.append(f"{os.path.basename(apk)}: {name}: {text}")
if found:
    print("Stripe's classes in an F-Droid APK:", *found, sep="\n", file=sys.stderr)
    sys.exit(1)
PYTHON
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
