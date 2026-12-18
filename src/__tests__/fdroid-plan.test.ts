// scripts/fdroid-plan.js: the APKs of a version in our F-Droid repository, for the release's jobs
// (release-production.yml), which must be the ones app.config.ts builds.
import { FDROID_ABIS, getBuildNumber } from "../../app.config";

const { spawnSync } = jest.requireActual<{
  spawnSync(
    file: string,
    args: string[],
    options: { env: Record<string, string | undefined>; encoding: "utf8" }
  ): { status: number | null; stdout: string; stderr: string };
}>("child_process");
const plan = jest.requireActual<{
  FDROID_ABIS: Record<string, number>;
  apks(version: string): { abi: string; versionCode: number; apk: string }[];
  checkPasskeyCertificate(env: Record<string, string | undefined>): void;
  getBuildNumber(version: string): number;
  releaseName(abi: string): string;
  repoPubkey(env: Record<string, string | undefined>): string | null;
}>("../../scripts/fdroid-plan.js");
const { version } = jest.requireActual<{ version: string }>("../../package.json");

const CERTIFICATE = "0123456789abcdef".repeat(4);
const LISTED = CERTIFICATE.toUpperCase().match(/../g)?.join(":") ?? "";
const PLAY = "AB:".repeat(31) + "AB";
/** A DER certificate's start, in hex, as `keytool -exportcert | xxd -p` writes it. */
const REPO_PUBKEY = "308205a83082039002";

/** The script's outputs and log, run as the release runs it, with `env` only. */
function run(env: Record<string, string>) {
  const result = spawnSync(process.execPath, ["scripts/fdroid-plan.js"], {
    env: { PATH: process.env.PATH, ...env },
    encoding: "utf8"
  });
  const outputs = Object.fromEntries(
    result.stdout
      .split("\n")
      .filter((line) => /^[a-z-]+=/.test(line))
      .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)])
  );
  return { status: result.status, outputs, stdout: result.stdout, stderr: result.stderr };
}

describe("the F-Droid plan", () => {
  it("gives each APK the versionCode app.config.ts builds it with", () => {
    expect(plan.FDROID_ABIS).toEqual(FDROID_ABIS);
    for (const each of [version, "3.0.11", "3.1.0", "12.999.999", "0.0.0"]) {
      expect(plan.getBuildNumber(each)).toBe(getBuildNumber(each));
      expect(plan.apks(each)).toEqual(
        Object.entries(FDROID_ABIS).map(([abi, digit]) => {
          const versionCode = getBuildNumber(each) * 10 + digit;
          return { abi, versionCode, apk: `ch.swissbitcoinpay.checkout_${versionCode}.apk` };
        })
      );
    }
    // On the GitHub release, each APK has its ABI's name, the same at every version.
    expect(Object.keys(FDROID_ABIS).map(plan.releaseName)).toEqual([
      "ch.swissbitcoinpay.checkout_armeabi-v7a.apk",
      "ch.swissbitcoinpay.checkout_x86.apk",
      "ch.swissbitcoinpay.checkout_arm64-v8a.apk",
      "ch.swissbitcoinpay.checkout_x86_64.apk"
    ]);
  });

  it("refuses a version app.config.ts refuses", () => {
    for (const invalid of ["3.0", "3.0.0-beta.1", "v3.0.0", "3.1000.0", "3.0.1000"]) {
      expect(() => getBuildNumber(invalid)).toThrow();
      expect(() => plan.apks(invalid)).toThrow(/Version/);
    }
  });

  // Android refuses the passkeys of an app whose certificate the RP ID's host does not list
  // (assetlinks.json, scripts/passkey-association.js): the APKs could open no wallet.
  it("refuses an F-Droid certificate the passkeys' association file does not list", () => {
    expect(() =>
      plan.checkPasskeyCertificate({
        FDROID_SIGNING_CERT_SHA256: CERTIFICATE,
        PASSKEY_ANDROID_CERT_SHA256: `${PLAY}, ${LISTED.toLowerCase()}`
      })
    ).not.toThrow();
    expect(() =>
      plan.checkPasskeyCertificate({
        FDROID_SIGNING_CERT_SHA256: CERTIFICATE,
        PASSKEY_ANDROID_CERT_SHA256: PLAY
      })
    ).toThrow(/not in PASSKEY_ANDROID_CERT_SHA256/);
    expect(() => plan.checkPasskeyCertificate({ FDROID_SIGNING_CERT_SHA256: CERTIFICATE })).toThrow(
      /not in PASSKEY_ANDROID_CERT_SHA256/
    );
    expect(() =>
      plan.checkPasskeyCertificate({
        FDROID_SIGNING_CERT_SHA256: "",
        PASSKEY_ANDROID_CERT_SHA256: LISTED
      })
    ).toThrow(/not a SHA-256/);

    const refused = run({
      FDROID_SIGNING_CERT_SHA256: CERTIFICATE,
      PASSKEY_ANDROID_CERT_SHA256: PLAY
    });
    expect(refused.status).toBe(1);
    expect(refused.outputs).toEqual({});
  });

  it("hands the release its matrix, versionCodes and release names", () => {
    const { status, outputs } = run({
      FDROID_SIGNING_CERT_SHA256: CERTIFICATE,
      PASSKEY_ANDROID_CERT_SHA256: LISTED,
      FDROID_REPO_PUBKEY: REPO_PUBKEY
    });
    expect(status).toBe(0);
    const apks = plan.apks(version);
    expect(JSON.parse(outputs.apks)).toEqual(apks);
    expect(JSON.parse(outputs["version-codes"])).toEqual(apks.map((apk) => apk.versionCode));
    expect(JSON.parse(outputs["apk-names"])).toEqual(
      Object.fromEntries(apks.map((apk) => [String(apk.versionCode), plan.releaseName(apk.abi)]))
    );
    expect(outputs.repository).toBe("true");
  });

  // Until the repository's certificate is set (fdroid/README.md), the release attaches the APKs to
  // the GitHub release, writes no repository, and says so: it does not fail.
  it("writes the repository only once its certificate is set, and says so", () => {
    const values = { FDROID_SIGNING_CERT_SHA256: CERTIFICATE, PASSKEY_ANDROID_CERT_SHA256: LISTED };
    const unset = run(values);
    expect(unset.status).toBe(0);
    expect(unset.outputs.repository).toBe("false");
    expect(unset.stdout).toMatch(
      /^::notice title=F-Droid repository::FDROID_REPO_PUBKEY is not set/m
    );
    expect(run({ ...values, FDROID_REPO_PUBKEY: "" }).outputs.repository).toBe("false");

    expect(plan.repoPubkey({ FDROID_REPO_PUBKEY: REPO_PUBKEY })).toBe(REPO_PUBKEY);
    expect(plan.repoPubkey({})).toBeNull();
    for (const invalid of [
      "30",
      "3082x5",
      "3082 05a8",
      "AB:CD",
      "308205A8",
      " ",
      `${REPO_PUBKEY}\n`
    ]) {
      expect(() => plan.repoPubkey({ FDROID_REPO_PUBKEY: invalid })).toThrow(/not a certificate/);
    }
    expect(run({ ...values, FDROID_REPO_PUBKEY: "AB:CD" }).status).toBe(1);
  });
});
