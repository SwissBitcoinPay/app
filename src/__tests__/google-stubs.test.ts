// Google's libraries that Expo's modules require on Android, though the app uses none of them, out
// of every Android build: Firebase Cloud Messaging (expo-notifications; the app receives no push
// on Android) and Google Play's Install Referrer (expo-application; the app never asks where it was
// installed from). In the stores' builds, their stubs (modules/*-stub) take their place by a
// dependency substitution (plugins/google-stubs). The F-Droid build, whose APK scanner refuses any
// class under Google's packages, a stub's too, removes the modules' code that uses them and leaves
// the stubs out (scripts/fdroid-prepare.js). Read as text: the native build itself is not run by
// the tests.
import appConfig from "../../app.config";
import { STUBS, SUBSTITUTION, withGoogleStubs } from "../../plugins/google-stubs/app.plugin";
import { withEnv } from "../../jest/env";
import { expo } from "../../package.json";

declare const __dirname: string;
const { join } = jest.requireActual<{ join(...segments: string[]): string }>("path");
const fs = jest.requireActual<{
  readFileSync(file: string, encoding: "utf8"): string;
  readdirSync(dir: string, options?: { recursive: true }): string[];
}>("fs");

const ROOT = join(__dirname, "..", "..");
const PLUGIN = "./plugins/google-stubs/app.plugin";

/** Each stub: the module that requires its library, the stub's module and its package's path. */
const STUB_MODULES = [
  {
    module: "expo-notifications",
    stub: "firebase-messaging-stub",
    pkg: "com/google/firebase/messaging",
    library: "com.google.firebase:firebase-messaging"
  },
  {
    module: "expo-application",
    stub: "install-referrer-stub",
    pkg: "com/android/installreferrer/api",
    library: "com.android.installreferrer:installreferrer"
  }
];

const sourcesOf = (stub: string, pkg: string) =>
  join(ROOT, "modules", stub, "android", "src", "main", "java", ...pkg.split("/"));

const plugins = (env: Record<string, string | undefined>) =>
  withEnv(
    {
      APP_VARIANT: "production",
      APP_DISTRIBUTION: undefined,
      FDROID_ABI: undefined,
      EAS_BUILD: undefined,
      ...env
    },
    () => appConfig({ config: {} } as Parameters<typeof appConfig>[0]).plugins ?? []
  );

describe("Google's libraries' stubs", () => {
  it("take their libraries' place in the stores' builds, not in F-Droid's", () => {
    expect(plugins({})).toContain(PLUGIN);
    const fdroid = plugins({
      APP_DISTRIBUTION: "fdroid",
      FDROID_ABI: "arm64-v8a",
      PASSKEY_RP_ID: "pay.example.com",
      EXPO_PUBLIC_BREEZ_API_KEY: "breez-key"
    });
    expect(fdroid).not.toContain(PLUGIN);
  });

  it("are left out of the F-Droid build only", () => {
    const prepare = jest.requireActual<{
      STUB_MODULES: string[];
      patchPackageJson(text: string): string;
    }>("../../scripts/fdroid-prepare.js");
    const stubs = STUB_MODULES.map(({ stub }) => stub);
    expect(prepare.STUB_MODULES).toEqual(stubs);
    const fdroid = JSON.parse(
      prepare.patchPackageJson(fs.readFileSync(join(ROOT, "package.json"), "utf8"))
    ) as typeof import("../../package.json");
    expect(fdroid.expo.autolinking.android.exclude).toEqual(expect.arrayContaining(stubs));
    for (const stub of stubs) expect(expo.autolinking.android.exclude).not.toContain(stub);
  });

  it("substitute each stub's project for its library in every project, once", () => {
    expect(STUBS.map(({ library, project }) => ({ library, project }))).toEqual(
      STUB_MODULES.map(({ library, stub }) => ({ library, project: `:${stub}` }))
    );
    const gradle = "allprojects {\n  repositories {\n    google()\n  }\n}\n";
    const patched = withGoogleStubs(gradle);
    expect(patched.startsWith(gradle.trimEnd())).toBe(true);
    for (const { library, stub } of STUB_MODULES) {
      expect(patched).toContain(`substitute(module("${library}")).using(project(":${stub}"))`);
    }
    expect(patched.endsWith(SUBSTITUTION)).toBe(true);
    expect(() => withGoogleStubs(patched)).toThrow(/replaced already/);
  });

  // Built from their sources, the modules compile against the stubs: an upgrade that uses more of
  // a library fails the build, never ships a missing class.
  it("are what the modules that require them compile against, built from their sources", () => {
    expect(expo.autolinking.android.buildFromSource).toEqual(
      STUB_MODULES.map(({ module }) => module)
    );
    for (const { stub } of STUB_MODULES) {
      const config = join(ROOT, "modules", stub, "expo-module.config.json");
      expect(JSON.parse(fs.readFileSync(config, "utf8"))).toEqual({ platforms: ["android"] });
    }
  });

  it("have every class of their library that the modules import", () => {
    for (const { module, stub, pkg } of STUB_MODULES) {
      const sources = join(ROOT, "node_modules", module, "android", "src");
      const prefix = pkg.replace(/\//g, "\\.");
      const imported = new Set<string>();
      for (const file of fs.readdirSync(sources, { recursive: true })) {
        if (!/\.(kt|java)$/.test(file)) continue;
        for (const [, name] of fs
          .readFileSync(join(sources, file), "utf8")
          .matchAll(new RegExp(`^import ${prefix}\\.(\\w+)`, "gm"))) {
          imported.add(name);
        }
      }
      expect({ module, imported: imported.size > 0 }).toEqual({ module, imported: true });
      const stubbed = fs
        .readdirSync(sourcesOf(stub, pkg))
        .map((file) => file.replace(/\.java$/, ""));
      for (const name of imported) {
        expect({ module, name, stubbed: stubbed.includes(name) }).toEqual({
          module,
          name,
          stubbed: true
        });
      }
    }
  });

  // Without Google Play, as on a device without the Play Store: expo-application's
  // getInstallReferrerAsync rejects (ApplicationInstallReferrerUnavailableException).
  it("tell every Install Referrer connection that the feature is not supported", () => {
    const client = fs.readFileSync(
      join(
        sourcesOf("install-referrer-stub", "com/android/installreferrer/api"),
        "InstallReferrerClient.java"
      ),
      "utf8"
    );
    expect(client).toContain(
      "listener.onInstallReferrerSetupFinished(InstallReferrerResponse.FEATURE_NOT_SUPPORTED);"
    );
    expect(
      fs.readFileSync(
        join(
          ROOT,
          "node_modules/expo-application/android/src/main/java/expo/modules/application/ApplicationModule.kt"
        ),
        "utf8"
      )
    ).toContain(
      "InstallReferrerClient.InstallReferrerResponse.FEATURE_NOT_SUPPORTED -> {\n            // API not available in the current Play Store app\n            continuation.resumeWithException(ApplicationInstallReferrerUnavailableException())"
    );
  });

  // Firebase's stub: Apache 2.0, Google's own sources trimmed
  // (gitlab.com/freed-by-fdroid/firebase-stubs): each file keeps its notice, the module the license.
  it("keep Firebase's stub's license", () => {
    const stub = join(ROOT, "modules", "firebase-messaging-stub");
    expect(fs.readFileSync(join(stub, "LICENSE"), "utf8")).toContain("Version 2.0, January 2004");
    const sources = sourcesOf("firebase-messaging-stub", "com/google/firebase/messaging");
    for (const file of fs.readdirSync(sources)) {
      expect(fs.readFileSync(join(sources, file), "utf8")).toContain(
        "Licensed under the Apache License, Version 2.0"
      );
    }
  });
});
