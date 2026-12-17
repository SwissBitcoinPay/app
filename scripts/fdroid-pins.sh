# shellcheck shell=bash
# The commit of fdroidserver that writes and reads our F-Droid repository's index
# (scripts/fdroid-index.sh and scripts/fdroid-verify.sh source this file): the release and the CI's
# rehearsal run the same code. A newer commit is a change of its own, which the rehearsal tries
# (fdroid/README.md).
# shellcheck disable=SC2034
FDROIDSERVER_COMMIT="e9dcaa11bccec6c0376563055756f7d96eb45ce5"

# fdroidserver at FDROIDSERVER_COMMIT, as root in debian:trixie-slim, with Debian's packages for
# what it runs (apksigner, the JDK's jarsigner, androguard…), as fdroiddata's CI installs it.
install_fdroidserver() {
  export DEBIAN_FRONTEND=noninteractive
  apt-get update
  apt-get install -qy --no-install-recommends fdroidserver git ca-certificates
  local dir
  dir="$(mktemp -d)/fdroidserver"
  git clone --quiet https://gitlab.com/fdroid/fdroidserver.git "$dir"
  git -C "$dir" -c advice.detachedHead=false checkout --quiet "$FDROIDSERVER_COMMIT"
  [ "$(git -C "$dir" rev-parse HEAD)" = "$FDROIDSERVER_COMMIT" ]
  export PATH="$dir:$PATH"
  export PYTHONPATH="$dir"
  echo "Debian packages:"
  dpkg-query -W fdroidserver apksigner androguard
}
