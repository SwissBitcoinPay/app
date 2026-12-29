# Our F-Droid repository

`https://fdroid.sattle.me/repo`: an F-Droid repository that users add to their F-Droid app, with
the stores' Android build of each version, one APK per ABI (`app.config.ts`, `FDROID_ABIS`),
signed with our F-Droid key. Bank cards need Google services on the phone (Stripe's Tap to Pay),
as on Google Play; the repository's listing says so (`AntiFeatures`).

- `config.yml`: fdroidserver's configuration of the repository (its address, name, description,
  icon); only the latest version is kept (`archive_older: 0`), the GitHub releases keep them all.
- `metadata/ch.swissbitcoinpay.checkout.yml`: the app's metadata, without any build: its anti-
  features, links, and the APK signing key the clients accept (`AllowedAPKSigningKeys`).
- `index.html`: the site's home page, which sends to fdroidserver's page of the repository
  (`repo/index.html`, with its address, fingerprint and QR code).

The listing's texts, images and changelogs are the stores' (`fastlane/metadata/android/`). The
production values (`FDROID_REPO_PUBKEY`, `FDROID_SIGNING_CERT_SHA256`) are written in at the
release (`scripts/fdroid-index.sh`), never in these files.

## How a release fills it

`.github/workflows/release-production.yml`, the `fdroid-*` jobs, beside the stores' release, which
waits for none of them:

1. `fdroid-plan` (`scripts/fdroid-plan.js`): the version's APKs and their versionCodes, and whether
   the repository is written (not before `FDROID_REPO_PUBKEY` is set).
2. `fdroid-build`, one job per ABI (`scripts/fdroid-build-apk.sh`): the production variant built
   by Gradle as an unsigned APK, with `FDROID_ABI` set, which changes three things only: the ABI
   built, the versionCode (the build number times 10, plus the ABI's digit) and no signing
   config (`plugins/unsigned-release`). No secret: the values it is given are public.
3. `fdroid-sign` (environment `fdroid`): the APKs signed with the F-Droid key, alias `fdroid`, by
   apksigner 34.
4. `fdroid-publish`: the APKs attached to the tag's GitHub release, one per ABI
   (`ch.swissbitcoinpay.checkout_<ABI>.apk`).
5. `fdroid-index` (`scripts/fdroid-index.sh`): `fdroid update --nosign` in `debian:trixie-slim`,
   with fdroidserver at the commit `scripts/fdroid-pins.sh` names: the site, its indexes
   unsigned. No key.
6. `fdroid-sign-index` (environment `fdroid`): `entry.jar` and `index-v1.jar` signed with the
   repository's key, alias `repo`, by apksigner and jarsigner, as fdroidserver's `signindex` signs
   them. fdroidserver never runs beside a key.
7. `fdroid-verify` (`scripts/fdroid-verify.sh`): the site read as a client reads it: the indexes'
   signatures by the repository's certificate, the versions of this release only, each APK's
   hash, size and signer.
8. `fdroid-pages`: that site as the artifact GitHub Pages deploys, `github-pages-<attempt>`.
9. `fdroid-deploy` (environment `github-pages`): that artifact on GitHub Pages.

Until `FDROID_REPO_PUBKEY` is set, the APKs still reach the GitHub release; the jobs from
`fdroid-index` on are skipped, with a notice, and the release stays green.

When only `fdroid-deploy` failed (GitHub Pages down, for example), "Re-run failed jobs" on the
release's run deploys the same artifact again, nothing to delete first. It is kept 30 days, as long
as GitHub lets a run be re-run.

## Rehearsal on a pull request

A pull request from this repository that changes what the repository is made of (`fdroid/`,
`scripts/fdroid-*`, the listing, `app.config.ts`, `plugins/`, `modules/`, the dependencies, the CI
and release workflows) rehearses it in CI (`ci.yml`, `fdroid-rehearsal`, outside the required
check): the `arm64-v8a` APK built with stand-in values, keys made for the job, then signed, the
index written, signed and verified with the release's scripts and signing commands
(`deploy-workflows.test.ts` compares them). The site is the run's artifact
`fdroid-rehearsal-site`.

## Once, by hand

1. The repository's key, kept offline too:

   ```bash
   keytool -genkeypair -keystore fdroid-repo.p12 -storetype PKCS12 -alias repo -keyalg RSA \
     -keysize 4096 -validity 10000 -dname "CN=sattle.me F-Droid repository"
   base64 -w 0 fdroid-repo.p12            # secret FDROID_REPO_KEYSTORE, environment fdroid
   keytool -exportcert -keystore fdroid-repo.p12 -storetype PKCS12 -alias repo \
     | xxd -p -c 100000                   # variable FDROID_REPO_PUBKEY, of the repository
   ```

   Its password: secret `FDROID_REPO_KEYSTORE_PASSWORD`, environment `fdroid`.

2. DNS: `fdroid.sattle.me`, a CNAME to `swissbitcoinpay.github.io`.
3. Settings › Pages: source "GitHub Actions", custom domain `fdroid.sattle.me`, "Enforce HTTPS".
4. Settings › Environments › `github-pages` and `fdroid`: deployments from the tags `v*` only, no
   reviewer. The release's one approval is its `approve` job's (`release-production.yml`).
5. F-Droid: ask for the removal of `ch.swissbitcoinpay.checkout` from fdroiddata
   (`gitlab.com/fdroid/fdroiddata`), and close any pending request for version 3.
6. After the first release: add the repository on a phone, install the app, take a real card
   payment; on a phone without Google services too if possible.

## Losing a key

- The repository's key: the clients refuse an index signed by another key. A new key means a new
  `FDROID_REPO_PUBKEY`, and every user removes the repository and adds it again, with its new
  fingerprint. The installed app is kept.
- The F-Droid key (the APKs'): no update reaches the installed apps; every user uninstalls and
  installs again, then finds the account again with the passkey. The new key's certificate goes
  in the passkeys' association (`FDROID_SIGNING_CERT_SHA256`, `PASSKEY_ANDROID_CERT_SHA256`).

## Changing hosts

The address is ours, not the host's: point `fdroid.sattle.me` at another host that serves the
same site over HTTPS (the `fdroid-site` artifact of the release, or the deploy job changed), and
users change nothing. Only `repo_url` (`config.yml`) and the key are the clients'.

GitHub Pages' limits: a site of 1 GB at most (four APKs of a version make about 450 MB), and a
soft 100 GB a month of transfer, about 900 downloads of 110 MB, updates included. Pages caches the
files for 10 minutes: a client that reads an index a release just replaced may ask for an APK no
longer there, and reads the index again.
