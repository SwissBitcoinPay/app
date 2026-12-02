# F-Droid recipe

F-Droid builds the Android app from source with this recipe (fdroiddata's `metadata/` file for
`ch.swissbitcoinpay.checkout`), one APK per ABI (`app.config.ts`, `FDROID_ABIS`).

- `metadata/ch.swissbitcoinpay.checkout.yml`: the app's build entries, with a placeholder
  (`@NAME@`) for each production value. `node scripts/fdroid-recipe.js <directory>` writes them in
  from the environment, as fdroiddata lays the files out.
- `srclibs/`: the source libraries the recipe names. `breez-spark-sdk.yml` is ours; `rustup.yml`
  is a copy of fdroiddata's, for the release's own builds.

At each release (`.github/workflows/release-production.yml`, `fdroid-*` jobs), the recipe is built
as F-Droid builds it (`scripts/fdroid-build-apk.sh`: fdroidserver in F-Droid's buildserver image,
without any secret), the APKs are signed with the F-Droid key after a reviewer's approval, checked
as F-Droid checks them (`scripts/fdroid-verify-apk.sh`) and attached to the tag's GitHub release.
F-Droid publishes them once its own build of the recipe gives the same bytes (`Binaries`,
`AllowedAPKSigningKeys`): every build of a commit must be identical.

A version: `release-notes/README.md`, "Releasing a version".

## fdroiddata

F-Droid builds from its own copy of the recipe, in fdroiddata (gitlab.com/fdroid/fdroiddata,
`metadata/ch.swissbitcoinpay.checkout.yml`, with this one's `srclibs/breez-spark-sdk.yml`): this
file with the production values written in (the release's `fdroid-recipe` artifact), after
fdroiddata's past builds of the app, in the layout `fdroid rewritemeta` writes.

At each release tag, F-Droid finds the new version by itself (`UpdateCheckMode`, `UpdateCheckData`:
this file as the tag has it) and copies its last builds for the new versionCodes
(`VercodeOperation`), with the tag's commit: only `versionName`, `versionCode` and `commit` change.
Any other change to the builds (their steps, a pinned source, a production value) reaches F-Droid
only through a merge request to fdroiddata, with this file as the release renders it: until then,
F-Droid's build of the new version is not ours, and it publishes none of our APKs.
