#!/usr/bin/env bash
# Installs the project's dependencies as the F-Droid build does (its prebuild's `npm ci`), with the
# Node.js and npm its recipe's sudo commands install (Debian forky's), in Debian trixie, as
# F-Droid's buildserver is: ci.yml's fdroid-rehearsal-npm compares the node_modules it makes with
# those of .nvmrc's Node and its npm, and of npm 12. Logs the Debian packages it installed.
#
# Usage, as root in debian:trixie-slim:
#   scripts/fdroid-npm-forky.sh <checkout>
set -euo pipefail

if [ "$#" -ne 1 ]; then
  echo "Usage: $0 <checkout>" >&2
  exit 2
fi
CHECKOUT="$(cd "$1" && pwd)"
RECIPE="$CHECKOUT/fdroid/metadata/ch.swissbitcoinpay.checkout.yml"
export DEBIAN_FRONTEND=noninteractive

# What F-Droid's buildserver image has and debian:trixie-slim has not: the certificates of HTTPS,
# which the recipe's Debian sources and npm's downloads use, and git, for npm's git dependency.
apt-get update
apt-get install -y --no-install-recommends ca-certificates git

# The recipe's sudo commands, as its first build lists them (a folded line joined again), in order.
mapfile -t commands < <(awk '
  /^    sudo:$/ { inside = 1; next }
  inside && /^      - / { if (item != "") print item; item = substr($0, 9); next }
  inside && /^        / { sub(/^ +/, ""); item = item " " $0; next }
  inside { if (item != "") print item; exit }
' "$RECIPE")
if [ "${#commands[@]}" -eq 0 ]; then
  echo "The recipe has no sudo commands." >&2
  exit 1
fi
for command in "${commands[@]}"; do
  echo "+ $command"
  bash -c "$command"
done

echo "Debian packages of the install:"
dpkg-query -W nodejs npm
echo "node $(node --version), npm $(npm --version)"

cd "$CHECKOUT"
EXPO_PUBLIC_SKIP_POSTINSTALL=1 npm ci --no-audit --no-fund
