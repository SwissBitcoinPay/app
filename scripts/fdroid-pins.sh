# shellcheck shell=bash
# The commits the F-Droid scripts work at (scripts/fdroid-*.sh source this file), each one of
# fdroiddata's CI (gitlab.com/fdroid/fdroiddata, .gitlab-ci.yml), whose jobs they repeat:
# - fdroidserver: its CI pins a35fdfdd and then pulls master; ours, master at a fixed commit, the
#   same for every build and check of a recipe;
# - fdroid-bootstrap-buildserver: the production buildserver's git configuration, as its CI pins it;
# - fdroiddata: its config (config.yml, config/), its source libraries (rustup, which
#   fdroid/srclibs/rustup.yml copies), its file for the app (the builds the whole file keeps) and
#   its CI's jobs, as of that commit.
# A newer commit of fdroidserver or fdroiddata takes a new rehearsal of the recipe (fdroid/README.md).
# shellcheck disable=SC2034
FDROIDSERVER_COMMIT="e9dcaa11bccec6c0376563055756f7d96eb45ce5"
# shellcheck disable=SC2034
BOOTSTRAP_COMMIT="b33507043e6750065745dd2d8c35d3bb5c633c11"
# shellcheck disable=SC2034
FDROIDDATA_COMMIT="8088d0305818979328c34bf214d4e5a5d523f2a2"
