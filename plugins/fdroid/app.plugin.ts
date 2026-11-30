import {
  withAppBuildGradle,
  withGradleProperties,
  withPlugins,
  type AndroidConfig,
  type ConfigPlugin
} from "expo/config-plugins";

/*
 * The F-Droid build's native project (app.config.ts, APP_DISTRIBUTION=fdroid). Each change expects
 * the text of Expo's template exactly: if the template changes, the build stops here.
 */

/*
 * Every Expo module is built from its sources (scripts/fdroid-prepare.js): Gradle's JVM then loads
 * more classes than the metaspace of Expo's template holds, and merging the app's dex fails (D8:
 * OutOfMemoryError: Metaspace). Its heap is enough.
 */
const JVM_ARGS = "org.gradle.jvmargs";
export const TEMPLATE_JVM_ARGS = "-Xmx2048m -XX:MaxMetaspaceSize=512m";
export const FDROID_JVM_ARGS = "-Xmx2048m -XX:MaxMetaspaceSize=1024m";

/*
 * React Native's Gradle plugin asks for a JDK 17 toolchain, which Gradle downloads when the machine
 * has none (foojay): a JDK built elsewhere. The F-Droid recipe installs Debian's; without it, the
 * build fails rather than download one.
 */
const AUTO_DOWNLOAD = "org.gradle.java.installations.auto-download";

/** `properties` (gradle.properties) for the F-Droid build: more metaspace, no JDK download. */
export function withFdroidGradleProperties(
  properties: AndroidConfig.Properties.PropertiesItem[]
): AndroidConfig.Properties.PropertiesItem[] {
  const named = (key: string) =>
    properties.filter((item) => item.type === "property" && item.key === key);
  const found = named(JVM_ARGS);
  const [current] = found;
  if (found.length !== 1 || current.type !== "property" || current.value !== TEMPLATE_JVM_ARGS) {
    throw new Error(`gradle.properties: ${JVM_ARGS} is not Expo's template value.`);
  }
  if (named(AUTO_DOWNLOAD).length > 0) {
    throw new Error(`gradle.properties: ${AUTO_DOWNLOAD} is set already.`);
  }
  return [
    ...properties.map((item) =>
      item === current ? { type: "property" as const, key: JVM_ARGS, value: FDROID_JVM_ARGS } : item
    ),
    { type: "property", key: AUTO_DOWNLOAD, value: "false" }
  ];
}

/*
 * The release APK unsigned (app-release-unsigned.apk): Expo's template signs it with the debug key.
 * F-Droid signs what it builds with its own key, or publishes ours when its build is the same as
 * the APK we signed (reproducible builds): both start from the unsigned APK.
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

const withFdroid: ConfigPlugin = (config) =>
  withPlugins(config, [
    (config) =>
      withGradleProperties(config, (config) => {
        config.modResults = withFdroidGradleProperties(config.modResults);
        return config;
      }),
    (config) =>
      withAppBuildGradle(config, (config) => {
        if (config.modResults.language !== "groovy") {
          throw new Error("android/app/build.gradle is not Groovy, as Expo's template.");
        }
        config.modResults.contents = withUnsignedRelease(config.modResults.contents);
        return config;
      })
  ]);

export default withFdroid;
