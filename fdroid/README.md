# F-Droid recipe

F-Droid builds the Android app from source with this recipe (fdroiddata's `metadata/` file for
`ch.swissbitcoinpay.checkout`), one APK per ABI (`app.config.ts`, `FDROID_ABIS`).

- `metadata/ch.swissbitcoinpay.checkout.yml`: the app's build entries, with a placeholder
  (`@NAME@`) for each production value. `node scripts/fdroid-recipe.js <directory>` writes them in
  from the environment, as fdroiddata lays the files out.
- `srclibs/`: the source libraries the recipe names. `breez-spark-sdk.yml` is ours; `rustup.yml`
  is a copy of fdroiddata's, for the release's own builds.

## What a build installs and runs

Every tool comes from Debian, through the recipe's `sudo` commands; the recipe downloads nothing
itself. Debian trixie's (the buildserver's) first: `gcc`, the C library's headers, and protoc
3.21.12 with its well-known types (`protobuf-compiler`, `libprotobuf-dev`), which builds the
Breez SDK's library from its sources (`scripts/fdroid-build-breez.sh`). Then JDK 17 from bookworm,
which React Native's Gradle plugin asks for. Then Node.js and npm from forky, added last so that
only they come from it.

The build then installs the dependencies (`npm ci`), takes Google's code out of them
(`scripts/fdroid-prepare.js`: no class of Firebase, Google Play services nor the Install Referrer
in the APK, which F-Droid's scanner refuses), builds the Breez library, and the APK with Gradle.
npm 12 installs the same `node_modules` as npm 11: `.npmrc` (`allow-git=all`) and `allowScripts`
in `package.json` give it npm 11's defaults.

## The file's layout

fdroiddata's CI fails a merge request whose file `fdroid rewritemeta` would change: the recipe is
kept in the layout it writes (single quotes, values folded at 80 columns, a trailing space where a
long value starts the next line), out of Prettier's reach (`.prettierignore`). The lines that hold
a production value are on one line each here: `scripts/fdroid-recipe.js` folds them once the
values are in, as fdroidserver's YAML emitter does. Never let an editor strip the trailing spaces:
the tests fail.

## Checks

- `scripts/fdroid-check-recipe.sh`: fdroiddata's jobs "fdroid lint" and "fdroid rewritemeta", in
  their image and with their packages, on the written recipe. Nothing printed, nothing changed.
- `scripts/fdroid-check-apk.sh`: fdroiddata's job "check apk" on the APKs, read from fdroiddata's
  `.gitlab-ci.yml`: no class of a non-free library, nothing critical.
- `scripts/fdroid-verify-apk.sh`: our signature checked as F-Droid checks it before publishing our
  APK.

They and `scripts/fdroid-build-apk.sh` work at the commits of fdroidserver and fdroiddata that
`scripts/fdroid-pins.sh` names. fdroiddata's CI follows fdroidserver's master: a lint rule added
after that commit is seen only once the pin moves.

## Rehearsal on a pull request

A pull request from this repository that changes what the F-Droid build is made of (`fdroid/`,
`scripts/fdroid-*`, `package.json`, `package-lock.json`, `.nvmrc`, `.npmrc`, `app.config.ts`,
`plugins/`, `modules/`, or the CI and release workflows) rehearses the release in CI (`ci.yml`, the
`fdroid-*` jobs, outside the required check): the recipe checked with stand-in values, alone and as
the whole file for fdroiddata; `npm ci` with `.nvmrc`'s npm, npm 12.2.2 and Debian forky's npm,
which must give the same `node_modules`; each APK built twice in a row in a job of its own, from the
pull request's commit, the two compared byte for byte, then checked as fdroiddata checks them, and
each APK's Breez library compared with the npm package's: the same exports and uniffi checksums
(`scripts/fdroid-breez-interface.js`). The builds take one to three hours. The run's annotations
give each result, the Debian versions installed and the APKs' SHA-256.

Some GitHub runners are refused by the Maven repositories for a while: a build that stops at
Gradle's first download (`Plugin [id: 'org.gradle.toolchains.foojay-resolver-convention', …] was
not found`) failed on its runner's network, not on the recipe, and fails again on that runner.
"Re-run failed jobs" runs it on another runner; the same holds for the release's builds.

## Release

At each release (`.github/workflows/release-production.yml`, `fdroid-*` jobs), the recipe is built
as F-Droid builds it (`scripts/fdroid-build-apk.sh`: fdroidserver in F-Droid's buildserver image,
without any secret), the APKs are signed with the F-Droid key after a reviewer's approval, checked
as F-Droid checks them and attached to the tag's GitHub release. F-Droid publishes them once its
own build of the recipe gives the same bytes (`Binaries`, `AllowedAPKSigningKeys`): every build of
a commit must be identical.

The same release checks the recipe with its production values (`fdroid-recipe-check`) and keeps the
whole file for fdroiddata as its artifact `fdroid-recipe-fdroiddata`: the file of fdroiddata's
merge request for that version.

A version: `release-notes/README.md`, "Releasing a version".

## fdroiddata

F-Droid builds from its own copy of the recipe, in fdroiddata (gitlab.com/fdroid/fdroiddata,
`metadata/ch.swissbitcoinpay.checkout.yml`, with this one's `srclibs/breez-spark-sdk.yml`): this
file with the production values written in, after fdroiddata's past builds of the app, as they
are (`node scripts/fdroid-recipe.js <directory> <fdroiddata's file>`, the release's
`fdroid-recipe-fdroiddata` artifact).

At each release tag, F-Droid finds the new version by itself (`UpdateCheckMode`, `UpdateCheckData`:
this file as the tag has it) and copies its last builds for the new versionCodes
(`VercodeOperation`), with the tag's commit: only `versionName`, `versionCode` and `commit` change.
Any other change to the builds (their steps, a pinned source, a production value) reaches F-Droid
only through a merge request to fdroiddata, with this file as the release renders it: until then,
F-Droid's build of the new version is not ours, and it publishes none of our APKs.

## Risk: forky moves

forky is Debian's testing release: its `nodejs` and `npm`, and what they pull from forky (the C
library, ICU…), change over time, between our build and F-Droid's.

- A Node.js or npm outside `devEngines` (`package.json`: Node 24 from 24.22.2, npm 11 or 12): the
  build fails at `npm ci`. A new recipe is needed.
- A version `devEngines` accepts that installs or builds otherwise: F-Droid's APK is no longer
  ours, and F-Droid publishes none of our APKs. Remedy: a new version, or F-Droid's build run again
  while forky has not moved.

Every build logs the Debian versions it installed (`dpkg-query`, at the end of
`scripts/fdroid-build-apk.sh`; the rehearsal's annotations): compare ours with F-Droid's build log.
