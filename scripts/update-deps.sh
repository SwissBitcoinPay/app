#!/usr/bin/env bash
# The weekly dependency update: every dependency of the app in one change, majors and a new Expo
# SDK included. npm packages, the Expo packages expo-doctor checks, expo-doctor, Node.js, the
# SHA-pinned GitHub Actions and the fixes of `npm audit`'s advisories.
#
# The 7-day rule: a version is installed once it has been published for 7 days, 14 days when it is
# a new major (a package's, Expo's SDK, Node.js's): a broken or malicious release is mostly pulled
# or fixed within days, before it reaches the app. Security fixes are the exception, installed
# whatever their age: `npm audit`'s (with an override for a package of the tree) and Node.js's
# security releases. The versions are chosen by scripts/update-deps.js, which documents each rule.
#
# A deprecated version (npm's `deprecated`) is never installed: a deprecated package is replaced,
# not updated, and the report lists each one of the app under To replace. The one exception is a
# security fix of a deprecated line under the very same notice, when that line has no other fix.
# A deprecated version that comes in all the same with another package fails the checks, unless
# <ref> had that package under the same notice, or it is accepted by hand, which the report notes:
#   DEPS_ACCEPT_DEPRECATED="name@version name@version" npm run deps:update
#
# Usage, from a clean checkout of origin/main, with .nvmrc's Node, `gh` signed in:
#   npm run deps:update [-- YYYY-MM-DD]      (the day the cutoffs count from, today by default)
#
# Builds nothing: it checks the result with `npm ci`, `npm ls --all`, the age of every version it
# brought into the lockfile, `npm run check` and `npm run doctor`, and prints the pull request's
# tables last. What it cannot do by itself, the person running it does: a new major's code changes
# and tests, a new Expo SDK's upgrade guide, the release notes of the Breez SDK, @noble, @scure,
# expo and react-native.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

TODAY="${1:-$(date -u +%F)}"
WORK="$(mktemp -d)"
STATE="$WORK/state.json"
update() { node scripts/update-deps.js "$1" --today "$TODAY" --state "$STATE" "${@:2}"; }

if [ -n "$(git status --porcelain)" ]; then
  echo "The checkout has changes: start from a clean checkout of origin/main." >&2
  exit 1
fi
if [ "$(node --version)" != "v$(cat .nvmrc)" ]; then
  echo "Warning: Node $(node --version) is not .nvmrc's (v$(cat .nvmrc))." >&2
fi

eval "$(update cutoffs)"
echo "Cutoffs: $MINOR_CUTOFF (7 days), $MAJOR_CUTOFF (14 days, a new major)."

# The Breez SDK's native binaries are not needed by the checks (.claude/hooks/session-start.sh).
export EXPO_PUBLIC_SKIP_POSTINSTALL=1
# Node's fetch (expo-doctor, the Wix plugin's files Metro's config reads) through the environment's
# proxy, when there is one, as npm and gh go.
export NODE_USE_ENV_PROXY=1
npm_install() { npm install --no-audit --no-fund --before="$MINOR_CUTOFF" "$@"; }
npm ci --no-audit --no-fund

echo "== Expo: expo, then the packages of its list"
update expo
npm_install
# `expo install --fix` installs with npm: the cutoff reaches it through npm's environment. Expo's
# servers' list first; the installed expo's own (bundledNativeModules.json) when they cannot be
# reached or recommend a version that is still too recent (npm finds none before the cutoff).
# It fails once the dependencies are installed, before the devDependencies, when one of them has a
# config plugin that app.config.ts does not name (a dynamic config, which it cannot edit): run
# again, it has only the rest to install. Its output names the plugin, which the app may not need.
expo_fix() { npx expo install --fix || npx expo install --fix; }
export npm_config_before="$MINOR_CUTOFF"
cp package.json package-lock.json "$WORK/"
if ! expo_fix; then
  echo "expo install --fix failed with Expo's servers' list: the installed expo's list instead."
  cp "$WORK/package.json" "$WORK/package-lock.json" .
  EXPO_OFFLINE=1 expo_fix
fi
unset npm_config_before
update pin
npm_install

echo "== The other direct dependencies and expo-doctor"
update packages
npm_install

echo "== The tree: every package to its newest version within its ranges, overrides out"
update overrides-drop
update transitive

# The tree's refresh took every fix that waited 7 days within the tree's ranges. What `npm audit`
# still finds: a fix of the same major too recent or out of a range, installed alone with an
# override (never `npm audit fix`, which moves the packages on a vulnerable one's path as well).
echo "== Security: the fixes npm audit still asks for, whatever their age"
update overrides-audit
# No cutoff here, or npm would find no recent fix. A package the fixes bring along that has not
# waited fails verify-ages below.
npm install --no-audit --no-fund
update allow-scripts origin/main
# Fails when the audit itself fails: a failed audit is never "no advisory".
update audit-status

echo "== GitHub Actions and Node.js"
update actions
update node

echo "== Checks: no build"
npm ci --no-audit --no-fund
npm ls --all > /dev/null
update verify-ages origin/main
update report origin/main > "$WORK/report.md"
npm run check
npm run doctor

echo "== The pull request's tables"
cat "$WORK/report.md"
echo "Report: $WORK/report.md"
