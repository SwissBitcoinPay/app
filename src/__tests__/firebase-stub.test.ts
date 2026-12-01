// Firebase Cloud Messaging out of every Android build: expo-notifications requires it, the app
// receives no push on Android (app.config.ts, expo-notifications). Its stub
// (modules/firebase-messaging-stub) takes its place: by a dependency substitution in the stores'
// builds (plugins/firebase-stub), in expo-notifications' build file in F-Droid's
// (scripts/fdroid-prepare.js). Read as text: the native build itself is not run by the tests.
import appConfig from "../../app.config";
import {
  FIREBASE_MESSAGING,
  STUB_PROJECT,
  SUBSTITUTION,
  withFirebaseStub
} from "../../plugins/firebase-stub/app.plugin";
import { withEnv } from "../../jest/env";
import { expo } from "../../package.json";

declare const __dirname: string;
const { join } = jest.requireActual<{ join(...segments: string[]): string }>("path");
const fs = jest.requireActual<{
  readFileSync(file: string, encoding: "utf8"): string;
  readdirSync(dir: string, options?: { recursive: true }): string[];
}>("fs");

const ROOT = join(__dirname, "..", "..");
const STUB = join(ROOT, "modules", "firebase-messaging-stub");
const STUB_SOURCES = join(
  STUB,
  "android",
  "src",
  "main",
  "java",
  "com",
  "google",
  "firebase",
  "messaging"
);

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

describe("Firebase Cloud Messaging's stub", () => {
  it("takes Firebase Cloud Messaging's place in the stores' builds, not in F-Droid's", () => {
    expect(plugins({})).toContain("./plugins/firebase-stub/app.plugin");
    const fdroid = plugins({
      APP_DISTRIBUTION: "fdroid",
      FDROID_ABI: "arm64-v8a",
      PASSKEY_RP_ID: "pay.example.com",
      EXPO_PUBLIC_BREEZ_API_KEY: "breez-key"
    });
    expect(fdroid).not.toContain("./plugins/firebase-stub/app.plugin");
  });

  it("substitutes the stub's project for Firebase Cloud Messaging in every project, once", () => {
    const gradle = "allprojects {\n  repositories {\n    google()\n  }\n}\n";
    const patched = withFirebaseStub(gradle);
    expect(patched.startsWith(gradle.trimEnd())).toBe(true);
    expect(patched).toContain(
      `substitute(module("${FIREBASE_MESSAGING}")).using(project("${STUB_PROJECT}"))`
    );
    expect(patched.endsWith(SUBSTITUTION)).toBe(true);
    expect(() => withFirebaseStub(patched)).toThrow(/replaced already/);
  });

  // Built from its sources, expo-notifications compiles against the stub: an upgrade that uses
  // more of Firebase fails the build, never ships a missing class.
  it("is what expo-notifications compiles against, built from its sources", () => {
    expect(expo.autolinking.android.buildFromSource).toEqual(["expo-notifications"]);
    expect(STUB_PROJECT).toBe(":firebase-messaging-stub");
    expect(JSON.parse(fs.readFileSync(join(STUB, "expo-module.config.json"), "utf8"))).toEqual({
      platforms: ["android"]
    });
  });

  it("has every class of Firebase Cloud Messaging that expo-notifications imports", () => {
    const sources = join(ROOT, "node_modules", "expo-notifications", "android", "src");
    const imported = new Set<string>();
    for (const file of fs.readdirSync(sources, { recursive: true })) {
      if (!/\.(kt|java)$/.test(file)) continue;
      for (const [, name] of fs
        .readFileSync(join(sources, file), "utf8")
        .matchAll(/^import com\.google\.firebase\.messaging\.(\w+)/gm)) {
        imported.add(name);
      }
    }
    expect(imported.size).toBeGreaterThan(0);
    const stubbed = fs.readdirSync(STUB_SOURCES).map((file) => file.replace(/\.java$/, ""));
    for (const name of imported)
      expect({ name, stubbed: stubbed.includes(name) }).toEqual({ name, stubbed: true });
  });

  // Apache 2.0, Google's own sources trimmed (gitlab.com/freed-by-fdroid/firebase-stubs): each
  // file keeps its notice, the module the license.
  it("keeps the stub's license", () => {
    expect(fs.readFileSync(join(STUB, "LICENSE"), "utf8")).toContain("Version 2.0, January 2004");
    for (const file of fs.readdirSync(STUB_SOURCES)) {
      expect(fs.readFileSync(join(STUB_SOURCES, file), "utf8")).toContain(
        "Licensed under the Apache License, Version 2.0"
      );
    }
  });
});
