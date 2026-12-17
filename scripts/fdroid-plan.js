// The APKs of a version in our F-Droid repository (fdroid/), for the release's jobs
// (.github/workflows/release-production.yml): one per ABI, with the versionCode app.config.ts gives
// it (FDROID_ABIS, getBuildNumber: fdroid-plan.test.ts keeps them equal), its file's name in the
// jobs and the repository (by versionCode, as scripts/fdroid-build-apk.sh writes it) and on the
// GitHub release (by ABI).
//
//   node scripts/fdroid-plan.js
//
// Reads package.json's version and, from the environment, the SHA-256 of the F-Droid signing
// certificate (FDROID_SIGNING_CERT_SHA256), the certificates the passkeys' association file lists
// (PASSKEY_ANDROID_CERT_SHA256, scripts/passkey-association.js) and the repository's certificate
// (FDROID_REPO_PUBKEY, hex). Writes to $GITHUB_OUTPUT (stdout without it):
// - `apks`: the APKs, as the build's matrix (`abi`, `versionCode`, `apk`);
// - `version-codes`: their versionCodes (JSON);
// - `apk-names`: their names on the GitHub release, by versionCode (JSON);
// - `repository`: whether the index is written, signed and deployed: not before FDROID_REPO_PUBKEY
//   is set (fdroid/README.md), a notice then says so.
// Fails when the version is not one app.config.ts accepts, when the F-Droid signing certificate is
// not among the passkeys' (its APKs could use no passkey), or when FDROID_REPO_PUBKEY is not a
// certificate. Needs Node.js only: no package.
const fs = require("node:fs");
const path = require("node:path");

const APP_ID = "ch.swissbitcoinpay.checkout";

/** app.config.ts's FDROID_ABIS: each ABI's digit, the last of its versionCode. */
const FDROID_ABIS = { "armeabi-v7a": 1, x86: 2, "arm64-v8a": 3, x86_64: 4 };

/** app.config.ts's getBuildNumber: MAJOR * 1_000_000 + MINOR * 1_000 + PATCH. */
function getBuildNumber(semver) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(semver);
  if (!match) {
    throw new Error(`Version "${semver}" must be MAJOR.MINOR.PATCH (no pre-release suffix).`);
  }
  const [major, minor, patch] = match.slice(1).map(Number);
  if (minor > 999 || patch > 999) {
    throw new Error(`Version "${semver}": MINOR and PATCH must be <= 999.`);
  }
  return major * 1_000_000 + minor * 1_000 + patch;
}

/** The APKs of `version`, in FDROID_ABIS' order. */
function apks(version) {
  const buildNumber = getBuildNumber(version);
  return Object.entries(FDROID_ABIS).map(([abi, digit]) => {
    const versionCode = buildNumber * 10 + digit;
    return { abi, versionCode, apk: `${APP_ID}_${versionCode}.apk` };
  });
}

/** An APK's name on the GitHub release: its ABI's, the same in every version. */
function releaseName(abi) {
  return `${APP_ID}_${abi}.apk`;
}

/**
 * Throws unless the F-Droid signing certificate (`FDROID_SIGNING_CERT_SHA256`, lowercase hex) is
 * one of `PASSKEY_ANDROID_CERT_SHA256` (AA:BB:… fingerprints, comma-separated), the certificates
 * whose apps the RP ID's host lets use its passkeys (assetlinks.json): Android refuses the passkeys
 * of an app signed otherwise.
 */
function checkPasskeyCertificate(env) {
  const certificate = (env.FDROID_SIGNING_CERT_SHA256 ?? "").trim();
  if (!/^[0-9a-f]{64}$/.test(certificate)) {
    throw new Error("FDROID_SIGNING_CERT_SHA256 is not a SHA-256 certificate fingerprint.");
  }
  const fingerprint = certificate.toUpperCase().match(/../g).join(":");
  const listed = (env.PASSKEY_ANDROID_CERT_SHA256 ?? "")
    .split(",")
    .map((entry) => entry.trim().toUpperCase());
  if (!listed.includes(fingerprint)) {
    throw new Error(
      "The F-Droid signing certificate is not in PASSKEY_ANDROID_CERT_SHA256: " +
        "its APKs could use no passkey."
    );
  }
}

/**
 * The repository's certificate (`FDROID_REPO_PUBKEY`: DER, in lowercase hex, as fdroidserver's
 * `repo_pubkey`), or null while it is not set. Throws on anything else than a DER sequence, a
 * space or a line break too: the jobs that read it after this one take it as it is.
 */
function repoPubkey(env) {
  const value = env.FDROID_REPO_PUBKEY ?? "";
  if (value === "") return null;
  if (!/^30(?:[0-9a-f]{2})+$/.test(value)) {
    throw new Error(
      "FDROID_REPO_PUBKEY is not a certificate in hex (keytool -exportcert | xxd -p)."
    );
  }
  return value;
}

if (require.main === module) {
  try {
    if (process.argv.length > 2) throw new Error("Usage: node scripts/fdroid-plan.js");
    const { version } = JSON.parse(
      fs.readFileSync(path.join(__dirname, "..", "package.json"), "utf8")
    );
    checkPasskeyCertificate(process.env);
    const repository = repoPubkey(process.env) !== null;
    const planned = apks(version);
    const names = Object.fromEntries(
      planned.map(({ abi, versionCode }) => [versionCode, releaseName(abi)])
    );
    const lines =
      `apks=${JSON.stringify(planned)}\n` +
      `version-codes=${JSON.stringify(planned.map(({ versionCode }) => versionCode))}\n` +
      `apk-names=${JSON.stringify(names)}\n` +
      `repository=${repository}\n`;
    if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, lines);
    else process.stdout.write(lines);
    if (!repository) {
      console.log(
        "::notice title=F-Droid repository::FDROID_REPO_PUBKEY is not set: the APKs go to " +
          "the GitHub release only, the repository is neither written nor deployed " +
          "(fdroid/README.md)."
      );
    }
    console.error(`F-Droid APKs of ${version}: ${planned.map(({ apk }) => apk).join(", ")}.`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}

module.exports = {
  FDROID_ABIS,
  apks,
  checkPasskeyCertificate,
  getBuildNumber,
  releaseName,
  repoPubkey
};
