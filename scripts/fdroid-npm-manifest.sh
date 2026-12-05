#!/usr/bin/env bash
# What an install put in <directory>/node_modules, one line per entry, sorted: each directory and
# link with its mode (a link with its target), each file with its mode, and its content's SHA-256.
# Two installs that print the same lines made the same node_modules (ci.yml, fdroid-rehearsal-npm,
# compares the F-Droid build's npm with ours).
#
# Usage: scripts/fdroid-npm-manifest.sh <directory>
set -euo pipefail

if [ "$#" -ne 1 ]; then
  echo "Usage: $0 <directory>" >&2
  exit 2
fi
cd "$1"
[ -d node_modules ] || {
  echo "No node_modules in $1." >&2
  exit 1
}
{
  find node_modules -type d -printf 'd %m %p\n'
  find node_modules -type l -printf 'l %m %p -> %l\n'
  find node_modules -type f -printf 'f %m %p\n'
  find node_modules -type f -print0 | xargs -0 -r sha256sum | sed 's/^/sha256 /'
} | LC_ALL=C sort
