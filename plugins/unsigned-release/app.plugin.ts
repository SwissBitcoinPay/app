import { withAppBuildGradle, type ConfigPlugin } from "expo/config-plugins";

/*
 * The release APK unsigned (app-release-unsigned.apk), for an APK of our F-Droid repository
 * (app.config.ts, FDROID_ABI): Expo's template signs it with the debug key; the release signs it
 * with the F-Droid key (.github/workflows/release-production.yml, fdroid-sign). The change expects
 * the text of Expo's template exactly: if the template changes, the prebuild stops here.
 */
const TEMPLATE_RELEASE_SIGNING =
  "        release {\n" +
  "            // Caution! In production, you need to generate your own keystore file.\n" +
  "            // see https://reactnative.dev/docs/signed-apk-android.\n" +
  "            signingConfig signingConfigs.debug\n";

/** `gradle` (android/app/build.gradle) with its release build left unsigned. */
export function withUnsignedRelease(gradle: string): string {
  const first = gradle.indexOf(TEMPLATE_RELEASE_SIGNING);
  if (first === -1 || gradle.indexOf(TEMPLATE_RELEASE_SIGNING, first + 1) !== -1) {
    throw new Error(
      "android/app/build.gradle: the release build is not signed as Expo's template."
    );
  }
  return gradle.replace(TEMPLATE_RELEASE_SIGNING, "        release {\n");
}

const withUnsignedReleasePlugin: ConfigPlugin = (config) =>
  withAppBuildGradle(config, (config) => {
    if (config.modResults.language !== "groovy") {
      throw new Error("android/app/build.gradle is not Groovy, as Expo's template.");
    }
    config.modResults.contents = withUnsignedRelease(config.modResults.contents);
    return config;
  });

export default withUnsignedReleasePlugin;
