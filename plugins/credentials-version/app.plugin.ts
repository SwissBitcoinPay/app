import { withProjectBuildGradle, type ConfigPlugin } from "expo/config-plugins";

/*
 * androidx.credentials (Credential Manager) at one version for every Android project, in every
 * Android build (the stores' and F-Droid's): the version the app runs with is the one each module
 * compiles against. A Kotlin call that leaves parameters at their defaults is compiled to the
 * class's synthetic constructor of the version it is compiled against; the app runs with the
 * highest version any module asks for, whose class may no longer have that constructor: the call
 * throws NoSuchMethodError. The Breez SDK's passkey module, built from its sources, asks for an
 * older version than modules/passkey-signal (CreatePublicKeyCredentialRequest), and catches only
 * Exception, not Error: creating a passkey would stop the app.
 * modules/passkey-signal asks for this version: the Signal API is in androidx.credentials from
 * 1.6.0. src/__tests__/credentials-version.test.ts fails for a module of modules/ that asks for
 * another version, or a native package (the Breez SDK) that asks for a newer one.
 */
export const CREDENTIALS_VERSION = "1.6.0";

/** The libraries' group: an exact match, so androidx.credentials.registry is not one of them. */
export const CREDENTIALS_GROUP = "androidx.credentials";

const MARKER =
  "// androidx.credentials at one version for every project (plugins/credentials-version).";

export const RESOLUTION =
  `\n${MARKER}\n` +
  "allprojects {\n" +
  "  configurations.configureEach {\n" +
  "    resolutionStrategy.eachDependency { details ->\n" +
  `      if (details.requested.group == "${CREDENTIALS_GROUP}") {\n` +
  `        details.useVersion("${CREDENTIALS_VERSION}")\n` +
  "      }\n" +
  "    }\n" +
  "  }\n" +
  "}\n";

/** `gradle` (android/build.gradle) with androidx.credentials at one version, once. */
export function withCredentialsVersion(gradle: string): string {
  if (gradle.includes(MARKER)) {
    throw new Error("android/build.gradle: androidx.credentials is at one version already.");
  }
  return `${gradle.trimEnd()}\n${RESOLUTION}`;
}

const withCredentialsVersionPlugin: ConfigPlugin = (config) =>
  withProjectBuildGradle(config, (config) => {
    if (config.modResults.language !== "groovy") {
      throw new Error("android/build.gradle is not Groovy, as Expo's template.");
    }
    config.modResults.contents = withCredentialsVersion(config.modResults.contents);
    return config;
  });

export default withCredentialsVersionPlugin;
