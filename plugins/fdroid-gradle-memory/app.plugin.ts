import { withGradleProperties, type AndroidConfig, type ConfigPlugin } from "expo/config-plugins";

/*
 * The F-Droid build (app.config.ts, APP_DISTRIBUTION=fdroid) builds every Expo module from its
 * sources (scripts/fdroid-prepare.js): Gradle's JVM then loads more classes than the metaspace of
 * Expo's template holds, and merging the app's dex fails (D8: OutOfMemoryError: Metaspace). Its
 * heap is enough. The template's value is expected exactly: if it changes, the build stops here.
 */
const PROPERTY = "org.gradle.jvmargs";
export const TEMPLATE_JVM_ARGS = "-Xmx2048m -XX:MaxMetaspaceSize=512m";
export const FDROID_JVM_ARGS = "-Xmx2048m -XX:MaxMetaspaceSize=1024m";

/** `properties` (gradle.properties) with Gradle's JVM arguments raised for the F-Droid build. */
export function withFdroidJvmArgs(
  properties: AndroidConfig.Properties.PropertiesItem[]
): AndroidConfig.Properties.PropertiesItem[] {
  const found = properties.filter((item) => item.type === "property" && item.key === PROPERTY);
  const [current] = found;
  if (found.length !== 1 || current.type !== "property" || current.value !== TEMPLATE_JVM_ARGS) {
    throw new Error(`gradle.properties: ${PROPERTY} is not Expo's template value.`);
  }
  return properties.map((item) =>
    item === current ? { type: "property", key: PROPERTY, value: FDROID_JVM_ARGS } : item
  );
}

const withFdroidGradleMemory: ConfigPlugin = (config) =>
  withGradleProperties(config, (config) => {
    config.modResults = withFdroidJvmArgs(config.modResults);
    return config;
  });

export default withFdroidGradleMemory;
