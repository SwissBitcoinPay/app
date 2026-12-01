// scripts/fdroid-prepare.js: what it removes from the dependencies before the F-Droid build, on the
// files the pinned versions ship (node_modules), so that an upgrade that moves them fails here.

// Node's types are not loaded (tsconfig `types` only lists jest): only what this test needs.
declare const __dirname: string;
type PrepareScript = {
  googleLibrariesLeft(dir: string): string[];
  patchApplicationGradle(text: string): string;
  patchApplicationModule(text: string): string;
  patchBreezGradle(text: string): string;
  patchNotificationsGradle(text: string): string;
  patchPackageJson(text: string): string;
  patchUpdatesManifest(text: string): string;
  removeLocalMavenRepos(modules: string): void;
  replaceOnce(text: string, from: string, to: string, label: string): string;
};
const { join } = jest.requireActual<{ join(...segments: string[]): string }>("path");
const fs = jest.requireActual<{
  mkdtempSync(prefix: string): string;
  mkdirSync(dir: string, options: { recursive: true }): void;
  readFileSync(file: string, encoding: "utf8"): string;
  writeFileSync(file: string, content: string): void;
  rmSync(path: string, options: { recursive: true; force: true }): void;
  existsSync(path: string): boolean;
}>("fs");
const { tmpdir } = jest.requireActual<{ tmpdir(): string }>("os");
const script = jest.requireActual<PrepareScript>("../../scripts/fdroid-prepare.js");

const ROOT = join(__dirname, "..", "..");
const read = (...segments: string[]) => fs.readFileSync(join(ROOT, ...segments), "utf8");

/** Lines naming one of Google's proprietary Android libraries. */
const GOOGLE = /com\.google\.android\.gms|com\.google\.firebase|play-services|installreferrer/;

describe("the F-Droid build's preparation", () => {
  it("removes Google Play services' passkey provider from the Breez SDK, and only it", () => {
    const shipped = read(
      "node_modules/@breeztech/breez-sdk-spark-react-native/android/build.gradle"
    );
    const patched = script.patchBreezGradle(shipped);
    expect(patched).not.toMatch(GOOGLE);
    expect(patched).toContain('implementation "androidx.credentials:credentials:1.3.0"');
    expect(shipped.split("\n").length - patched.split("\n").length).toBe(1);
  });

  // Every Android build has the stub in Firebase's place (plugins/firebase-stub); F-Droid's scanner
  // refuses a build file that names Firebase, so its build has it there instead.
  it("puts Firebase Cloud Messaging's stub in its place in expo-notifications", () => {
    const patched = script.patchNotificationsGradle(
      read("node_modules/expo-notifications/android/build.gradle")
    );
    expect(patched).not.toMatch(GOOGLE);
    expect(patched).toContain("  implementation project(':firebase-messaging-stub')\n");
    expect(patched).toContain("me.leolin:ShortcutBadger");
  });

  it("removes Google Play's install referrer from expo-application, which then rejects", () => {
    expect(
      script.patchApplicationGradle(read("node_modules/expo-application/android/build.gradle"))
    ).not.toMatch(GOOGLE);
    const module = script.patchApplicationModule(
      read(
        "node_modules/expo-application/android/src/main/java/expo/modules/application/ApplicationModule.kt"
      )
    );
    expect(module).not.toMatch(/com\.android\.installreferrer|InstallReferrerClient/);
    expect(module).toContain(
      "suspend fun getInstallReferrerAsync(): String =\n    throw ApplicationInstallReferrerUnavailableException()\n"
    );
    // The rest of the module is kept.
    expect(module).toContain("fun getLastUpdateTimeAsync()");
  });

  // Two builds of a commit must give the same APK (reproducible builds): its expo-updates manifest
  // takes the commit's time and an id derived from it, the same at every build.
  it("makes expo-updates' embedded manifest the same for every build of a commit", () => {
    const patched = script.patchUpdatesManifest(
      read("node_modules/expo-updates/utils/build/createManifestForBuildAsync.js")
    );
    expect(patched).not.toMatch(/randomUUID|new Date\(\)/);
    // The manifest's id and time, as the patched script computes them.
    const start = patched.indexOf("    const sourceDateEpoch");
    const end = patched.indexOf("        assets: []", start);
    const compute = new Function(
      "process",
      "_crypto",
      `${patched.slice(start, end)} }; return manifest;`
    ) as (process: unknown, crypto: unknown) => { id: string; commitTime: number };
    const crypto = () => ({ default: jest.requireActual("crypto") });
    const manifest = (epoch?: string) => compute({ env: { SOURCE_DATE_EPOCH: epoch } }, crypto);
    expect(manifest("1796032842")).toEqual(manifest("1796032842"));
    expect(manifest("1796032842").commitTime).toBe(1796032842000);
    expect(manifest("1796032842").id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/
    );
    expect(manifest("1796032843").id).not.toBe(manifest("1796032842").id);
    expect(() => manifest(undefined)).toThrow(/SOURCE_DATE_EPOCH is required/);
    expect(() => manifest("now")).toThrow(/SOURCE_DATE_EPOCH is required/);
  });

  it("builds every Expo module from its sources, keeping the modules left out", () => {
    const pkg = JSON.parse(script.patchPackageJson(read("package.json"))) as {
      expo: { autolinking: { android: { exclude: string[]; buildFromSource: string[] } } };
    };
    expect(pkg.expo.autolinking.android).toEqual({
      exclude: ["expo-camera"],
      buildFromSource: [".*"]
    });
    expect(() => script.patchPackageJson(JSON.stringify(pkg))).toThrow(/not as expected/);
  });

  it("refuses a file whose text moved, rather than build with Google code left in", () => {
    expect(() => script.patchBreezGradle("dependencies {}\n")).toThrow(/Breez SDK/);
    const twice = 'a\n  implementation "x"\n  implementation "x"\n';
    expect(() => script.replaceOnce(twice, '  implementation "x"\n', "", "twice")).toThrow(
      /exactly once/
    );
  });

  it("finds every Google library an Android build file still names", () => {
    const dir = fs.mkdtempSync(join(tmpdir(), "fdroid-prepare-"));
    try {
      fs.mkdirSync(join(dir, "kept", "android"), { recursive: true });
      fs.writeFileSync(
        join(dir, "kept", "android", "build.gradle"),
        "implementation 'androidx.core:core:1.17.0'\n"
      );
      fs.mkdirSync(join(dir, "@scope", "left", "android"), { recursive: true });
      fs.writeFileSync(
        join(dir, "@scope", "left", "android", "build.gradle"),
        "implementation 'androidx.core:core:1.17.0'\nimplementation 'com.google.mlkit:barcode-scanning:17.3.0'\n"
      );
      const left = script.googleLibrariesLeft(dir);
      expect(left).toHaveLength(1);
      expect(left[0]).toMatch(/left[/\\]android[/\\]build\.gradle:2: .*com\.google\.mlkit/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("removes the AARs Expo's modules ship, scoped or not, past node_modules' own files", () => {
    const dir = fs.mkdtempSync(join(tmpdir(), "fdroid-prepare-"));
    try {
      fs.writeFileSync(join(dir, ".package-lock.json"), "{}\n");
      for (const name of ["expo", join("@scope", "module")]) {
        fs.mkdirSync(join(dir, name, "local-maven-repo", "host"), { recursive: true });
        fs.mkdirSync(join(dir, name, "android"), { recursive: true });
      }
      fs.writeFileSync(join(dir, "@scope", ".DS_Store"), "");
      script.removeLocalMavenRepos(dir);
      for (const name of ["expo", join("@scope", "module")]) {
        expect(fs.existsSync(join(dir, name, "local-maven-repo"))).toBe(false);
        expect(fs.existsSync(join(dir, name, "android"))).toBe(true);
      }
      expect(fs.existsSync(join(dir, ".package-lock.json"))).toBe(true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
