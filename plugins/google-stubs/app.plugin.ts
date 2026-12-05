import { withProjectBuildGradle, type ConfigPlugin } from "expo/config-plugins";

/*
 * Google's libraries that Expo's modules require on Android, though the app uses none of them,
 * replaced by stubs of their own names (modules/*-stub), in every Android build: no Google code
 * where the app does not need it. Each module that requires one is built from its sources
 * (package.json, `expo.autolinking.android.buildFromSource`), against its stub.
 * - Firebase Cloud Messaging (expo-notifications): the Android app receives no push (app.config.ts,
 *   expo-notifications), only shows its own notices;
 * - Google Play's Install Referrer (expo-application): the app never asks where it was installed
 *   from; getInstallReferrerAsync rejects, as without the Play Store.
 * The stores' builds substitute the stubs for them here. The F-Droid build, whose APK scanner
 * refuses any class under Google's packages, a stub's too, does not use the stubs: it removes the
 * modules' code that needs those libraries (scripts/fdroid-prepare.js).
 */
export const STUBS = [
  { library: "com.google.firebase:firebase-messaging", project: ":firebase-messaging-stub" },
  { library: "com.android.installreferrer:installreferrer", project: ":install-referrer-stub" }
] as const;

const MARKER = "// Google's libraries replaced by their stubs (plugins/google-stubs).";

export const SUBSTITUTION =
  `\n${MARKER}\n` +
  "allprojects {\n" +
  "  configurations.configureEach {\n" +
  "    resolutionStrategy.dependencySubstitution {\n" +
  STUBS.map(
    ({ library, project }) =>
      `      substitute(module("${library}")).using(project("${project}"))\n`
  ).join("") +
  "    }\n" +
  "  }\n" +
  "}\n";

/** `gradle` (android/build.gradle) with Google's libraries replaced by their stubs, once. */
export function withGoogleStubs(gradle: string): string {
  if (gradle.includes(MARKER)) {
    throw new Error("android/build.gradle: Google's libraries are replaced already.");
  }
  return `${gradle.trimEnd()}\n${SUBSTITUTION}`;
}

const withGoogleStubsPlugin: ConfigPlugin = (config) =>
  withProjectBuildGradle(config, (config) => {
    if (config.modResults.language !== "groovy") {
      throw new Error("android/build.gradle is not Groovy, as Expo's template.");
    }
    config.modResults.contents = withGoogleStubs(config.modResults.contents);
    return config;
  });

export default withGoogleStubsPlugin;
