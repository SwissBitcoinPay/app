#!/usr/bin/env bash
# Builds the Breez SDK's native library (libbreez_sdk_spark_bindings.so) from its sources, for the
# F-Droid build of the Android app (scripts/fdroid-prepare.js): the npm package's postinstall
# downloads it built elsewhere, which F-Droid does not accept. Same sources, toolchain and options
# as the package's own release (breez/spark-sdk, .github/workflows/publish-react-native.yml and
# .github/actions/setup-build), so the library answers the package's generated bindings (same
# exports, same uniffi checksums).
#
# Usage: scripts/fdroid-build-breez.sh <checkout of breez/spark-sdk> <abi>...
#   abi: arm64-v8a, armeabi-v7a, x86_64 or x86
# Needs: rustup (the checkout's rust-toolchain.toml picks Rust), cargo-ndk 3.5.4, Debian trixie's
# protoc on PATH (libprotoc 3.21.12: protobuf-compiler, with libprotobuf-dev for the well-known
# types the SDK's .proto files import), ANDROID_NDK_HOME (NDK 27.3.13750724, r27d). The SDK's
# .proto files are proto3 with `optional` fields, which protoc reads by default from 3.15.
#
# The library is reproducible only at the same absolute paths: Cargo hashes the path of the
# checkout's own crates into their symbols. A reference build is made where F-Droid builds.
set -euo pipefail

if [ "$#" -lt 2 ]; then
  echo "Usage: $0 <checkout of breez/spark-sdk> <abi>..." >&2
  exit 2
fi

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PACKAGE="$ROOT/node_modules/@breeztech/breez-sdk-spark-react-native"
SDK="$(cd "$1" && pwd)"
shift

CARGO_NDK_VERSION="3.5.4"
PROTOC_VERSION="3.21.12"
NDK_REVISION="27.3.13750724"

# The checkout must be the tag of the installed package's version, whose bindings are generated
# from it, at the commit scripts/fdroid-prepare.js names (BREEZ_SDK_SOURCE).
VERSION="$(node -p "require('$PACKAGE/package.json').version")"
TAG="$(git -C "$SDK" describe --tags --exact-match HEAD)"
if [ "$TAG" != "$VERSION" ]; then
  echo "breez/spark-sdk is at $TAG, the installed package is $VERSION." >&2
  exit 1
fi
COMMIT="$(node -p "require('$ROOT/scripts/fdroid-prepare.js').BREEZ_SDK_SOURCE.commit")"
if [ "$(git -C "$SDK" rev-parse HEAD)" != "$COMMIT" ]; then
  echo "breez/spark-sdk's $TAG is not the commit scripts/fdroid-prepare.js names ($COMMIT)." >&2
  exit 1
fi
if [ -n "$(git -C "$SDK" status --porcelain)" ]; then
  echo "breez/spark-sdk has local changes." >&2
  exit 1
fi

# From the checkout: its rust-toolchain.toml picks Rust, there may be no default toolchain.
[ "$(cd "$SDK" && cargo ndk --version)" = "cargo-ndk $CARGO_NDK_VERSION" ] || {
  echo "cargo-ndk $CARGO_NDK_VERSION is required." >&2
  exit 1
}
[ "$(protoc --version)" = "libprotoc $PROTOC_VERSION" ] || {
  echo "protoc $PROTOC_VERSION is required." >&2
  exit 1
}
grep -qx "Pkg.Revision = $NDK_REVISION" "${ANDROID_NDK_HOME:?ANDROID_NDK_HOME is required}/source.properties" || {
  echo "NDK $NDK_REVISION is required at ANDROID_NDK_HOME." >&2
  exit 1
}

# Without the optional boltz-client, which this build does not compile and whose repository is not
# public (scripts/fdroid-breez-detach-boltz.js).
node "$ROOT/scripts/fdroid-breez-detach-boltz.js" "$SDK"

# The package's own options (packages/react-native/ubrn.config.yaml): uniffi-bindgen-react-native's
# default API level, its release profile, no server-side storage.
API_LEVEL=23
FEATURES="secp-lowmemory,release-max-level-debug"

# Breez's build paths, out of the library (setup-build): the registry's, the git dependencies' and
# the checkout's.
CARGO_HOME_DIR="${CARGO_HOME:-$HOME/.cargo}"
REMAP="--remap-path-prefix=$CARGO_HOME_DIR/registry/src/="
REMAP="$REMAP --remap-path-prefix=$CARGO_HOME_DIR/registry/src/index.crates.io-1949cf8c6b5b557f/="
REMAP="$REMAP --remap-path-prefix=$CARGO_HOME_DIR/git/checkouts/="
REMAP="$REMAP --remap-path-prefix=$SDK/="

for ABI in "$@"; do
  case "$ABI" in
    arm64-v8a) TARGET=aarch64-linux-android ;;
    armeabi-v7a) TARGET=armv7-linux-androideabi ;;
    x86_64) TARGET=x86_64-linux-android ;;
    x86) TARGET=i686-linux-android ;;
    *)
      echo "Unknown ABI $ABI." >&2
      exit 1
      ;;
  esac
  TARGET_ENV="$(echo "$TARGET" | tr 'a-z-' 'A-Z_')"
  (
    cd "$SDK"
    rustup target add "$TARGET" >/dev/null
    env "CARGO_TARGET_${TARGET_ENV}_RUSTFLAGS=$REMAP" \
      cargo ndk --manifest-path crates/breez-sdk/bindings/Cargo.toml --target "$TARGET" \
      --platform "$API_LEVEL" -- build --locked --profile release --no-default-features \
      --features "$FEATURES"
  )
  OUT="$PACKAGE/android/src/main/jniLibs/$ABI"
  mkdir -p "$OUT"
  cp "$SDK/target/$TARGET/release/libbreez_sdk_spark_bindings.so" "$OUT/"
  sha256sum "$OUT/libbreez_sdk_spark_bindings.so" >&2
done
