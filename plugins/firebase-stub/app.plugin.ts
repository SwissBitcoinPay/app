import { withProjectBuildGradle, type ConfigPlugin } from "expo/config-plugins";

/*
 * Firebase Cloud Messaging, which expo-notifications requires on Android, replaced by its stub
 * (modules/firebase-messaging-stub): the Android app receives no push (app.config.ts,
 * expo-notifications), only shows its own notices, and ships no Firebase code. expo-notifications is
 * built from its sources (package.json, `expo.autolinking.android.buildFromSource`), against the stub.
 * The F-Droid build, whose scanner refuses a build file that names Firebase, replaces the dependency
 * in expo-notifications' own build file instead (scripts/fdroid-prepare.js): the same stub.
 */
export const FIREBASE_MESSAGING = "com.google.firebase:firebase-messaging";
export const STUB_PROJECT = ":firebase-messaging-stub";

const MARKER = "// Firebase Cloud Messaging replaced by its stub (plugins/firebase-stub).";

export const SUBSTITUTION =
  `\n${MARKER}\n` +
  "allprojects {\n" +
  "  configurations.configureEach {\n" +
  "    resolutionStrategy.dependencySubstitution {\n" +
  `      substitute(module("${FIREBASE_MESSAGING}")).using(project("${STUB_PROJECT}"))\n` +
  "    }\n" +
  "  }\n" +
  "}\n";

/** `gradle` (android/build.gradle) with Firebase Cloud Messaging replaced by its stub, once. */
export function withFirebaseStub(gradle: string): string {
  if (gradle.includes(MARKER)) {
    throw new Error("android/build.gradle: Firebase Cloud Messaging is replaced already.");
  }
  return `${gradle.trimEnd()}\n${SUBSTITUTION}`;
}

const withFirebaseStubPlugin: ConfigPlugin = (config) =>
  withProjectBuildGradle(config, (config) => {
    if (config.modResults.language !== "groovy") {
      throw new Error("android/build.gradle is not Groovy, as Expo's template.");
    }
    config.modResults.contents = withFirebaseStub(config.modResults.contents);
    return config;
  });

export default withFirebaseStubPlugin;
