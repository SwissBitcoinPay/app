// androidx.credentials at one version for every Android project, in every Android build
// (plugins/credentials-version): each module, the Breez SDK's passkey module built from its sources
// too, compiles against the version the app runs with. A Kotlin call compiled against another
// version can target a synthetic constructor that the app's version no longer has: creating a
// passkey would throw NoSuchMethodError. Read as text: the native build itself is not run by the
// tests.
import appConfig from "../../app.config";
import {
  CREDENTIALS_GROUP,
  CREDENTIALS_VERSION,
  RESOLUTION,
  withCredentialsVersion
} from "../../plugins/credentials-version/app.plugin";
import { withEnv } from "../../jest/env";

declare const __dirname: string;
const { join, relative } = jest.requireActual<{
  join(...segments: string[]): string;
  relative(from: string, to: string): string;
}>("path");
const fs = jest.requireActual<{
  existsSync(path: string): boolean;
  readFileSync(file: string, encoding: "utf8"): string;
  readdirSync(dir: string): string[];
}>("fs");

const ROOT = join(__dirname, "..", "..");
const PLUGIN = "./plugins/credentials-version/app.plugin";
const BREEZ_SDK = "@breeztech/breez-sdk-spark-react-native";

/** A version Gradle reads as is: digits and dots, nothing to resolve. */
const PLAIN_VERSION = /^\d+(\.\d+)*$/;

/** Each androidx.credentials library `gradle` asks for: its name and its version, as written. */
function credentialsOf(gradle: string): { library: string; version: string }[] {
  return Array.from(
    gradle.matchAll(/["']androidx\.credentials:([\w.-]+):([^"'\s]+)["']/g),
    ([, library, version]) => ({ library, version })
  );
}

/** Negative, zero or positive as `a` is lower than, the same as or higher than `b`. */
function compareVersions(a: string, b: string): number {
  const [x, y] = [a, b].map((version) => version.split(".").map(Number));
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const difference = (x[i] ?? 0) - (y[i] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

/** The Android build file of each of `dir`'s packages (`@scope/name` too) that has one. */
function androidBuildFiles(dir: string): string[] {
  const packages = fs
    .readdirSync(dir)
    .flatMap((name) =>
      name.startsWith("@")
        ? fs.readdirSync(join(dir, name)).map((scoped) => join(dir, name, scoped))
        : [join(dir, name)]
    );
  return packages
    .flatMap((pkg) =>
      ["build.gradle", "build.gradle.kts"].map((file) => join(pkg, "android", file))
    )
    .filter((file) => fs.existsSync(file));
}

const plugins = (env: Record<string, string | undefined>) =>
  withEnv(
    {
      APP_VARIANT: undefined,
      APP_DISTRIBUTION: undefined,
      FDROID_ABI: undefined,
      EAS_BUILD: undefined,
      ...env
    },
    () => appConfig({ config: {} } as Parameters<typeof appConfig>[0]).plugins ?? []
  );

describe("androidx.credentials at one version", () => {
  it("is applied to the stores' builds and to F-Droid's, in every variant", () => {
    for (const variant of ["staging", "production"]) {
      expect(plugins({ APP_VARIANT: variant })).toContain(PLUGIN);
      expect(
        plugins({
          APP_VARIANT: variant,
          APP_DISTRIBUTION: "fdroid",
          FDROID_ABI: "arm64-v8a",
          PASSKEY_RP_ID: "pay.example.com",
          EXPO_PUBLIC_BREEZ_API_KEY: "breez-key"
        })
      ).toContain(PLUGIN);
    }
  });

  it("resolves every androidx.credentials library of every project to it, once", () => {
    const gradle = "allprojects {\n  repositories {\n    google()\n  }\n}\n";
    const patched = withCredentialsVersion(gradle);
    expect(patched.startsWith(gradle.trimEnd())).toBe(true);
    expect(patched.endsWith(RESOLUTION)).toBe(true);
    expect(RESOLUTION).toContain("allprojects {\n  configurations.configureEach {\n");
    expect(RESOLUTION).toContain("resolutionStrategy.eachDependency { details ->\n");
    expect(() => withCredentialsVersion(patched)).toThrow(/at one version already/);
  });

  // The group compared whole: androidx.credentials.registry's libraries keep their own versions.
  it("matches the androidx.credentials group exactly, and gives it the one version", () => {
    expect(CREDENTIALS_GROUP).toBe("androidx.credentials");
    expect(CREDENTIALS_VERSION).toMatch(PLAIN_VERSION);
    expect(RESOLUTION).toContain(
      `      if (details.requested.group == "${CREDENTIALS_GROUP}") {\n` +
        `        details.useVersion("${CREDENTIALS_VERSION}")\n` +
        "      }\n"
    );
    expect(RESOLUTION.match(/useVersion/g)).toHaveLength(1);
    expect(RESOLUTION).not.toMatch(/startsWith|contains|=~/);
  });

  // The Signal API (passkey renaming) is in androidx.credentials from 1.6.0.
  it("is the version modules/passkey-signal asks for", () => {
    const gradle = fs.readFileSync(
      join(ROOT, "modules", "passkey-signal", "android", "build.gradle"),
      "utf8"
    );
    expect(credentialsOf(gradle)).toEqual([
      { library: "credentials", version: CREDENTIALS_VERSION }
    ]);
  });

  it("is the only one the app's native modules ask for", () => {
    const asked = androidBuildFiles(join(ROOT, "modules")).flatMap((file) =>
      credentialsOf(fs.readFileSync(file, "utf8")).map((library) => ({
        file: relative(ROOT, file),
        ...library
      }))
    );
    expect(asked.length).toBeGreaterThan(0);
    expect(asked.filter(({ version }) => version !== CREDENTIALS_VERSION)).toEqual([]);
  });

  // Resolved down to CREDENTIALS_VERSION, a package compiled against a newer version could call
  // what the app's version does not have yet: raise CREDENTIALS_VERSION, and the version
  // modules/passkey-signal asks for, to the highest version a package asks for.
  it("is not older than what the Breez SDK or any other native package asks for", () => {
    const breez = credentialsOf(
      fs.readFileSync(join(ROOT, "node_modules", BREEZ_SDK, "android", "build.gradle"), "utf8")
    );
    expect(breez.map(({ library }) => library)).toContain("credentials");

    const newer = androidBuildFiles(join(ROOT, "node_modules")).flatMap((file) =>
      credentialsOf(fs.readFileSync(file, "utf8"))
        .filter(
          ({ version }) =>
            !PLAIN_VERSION.test(version) || compareVersions(version, CREDENTIALS_VERSION) > 0
        )
        .map((library) => ({ file: relative(ROOT, file), ...library }))
    );
    expect({ raiseCredentialsVersionFor: newer }).toEqual({ raiseCredentialsVersionFor: [] });
  });

  it("compares versions by their numbers", () => {
    expect(compareVersions("1.3.0", "1.6.0")).toBeLessThan(0);
    expect(compareVersions("1.10.0", "1.6.0")).toBeGreaterThan(0);
    expect(compareVersions("1.6", "1.6.0")).toBe(0);
    expect(compareVersions("2.0.0", "1.6.0")).toBeGreaterThan(0);
    expect(
      credentialsOf(
        'implementation "androidx.credentials:credentials:1.3.0"\n' +
          "implementation 'androidx.credentials:credentials-play-services-auth:1.3.0'\n" +
          'implementation "androidx.credentials.registry:registry-provider:1.0.0"\n'
      )
    ).toEqual([
      { library: "credentials", version: "1.3.0" },
      { library: "credentials-play-services-auth", version: "1.3.0" }
    ]);
  });
});
