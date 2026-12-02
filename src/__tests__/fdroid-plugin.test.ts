// plugins/fdroid: the F-Droid build's native project, from Expo's template. The template's text is
// read from the prebuild of a project (its android/), which the tests do not run: the expected text
// is the template's, and any other text is refused.
import {
  FDROID_JVM_ARGS,
  TEMPLATE_JVM_ARGS,
  withFdroidGradleProperties,
  withUnsignedRelease
} from "../../plugins/fdroid/app.plugin";

/** The buildTypes of Expo's template (android/app/build.gradle, Expo SDK 58). */
const TEMPLATE_BUILD_TYPES = `    buildTypes {
        debug {
            signingConfig signingConfigs.debug
        }
        release {
            // Caution! In production, you need to generate your own keystore file.
            // see https://reactnative.dev/docs/signed-apk-android.
            signingConfig signingConfigs.debug
            def enableShrinkResources = findProperty('android.enableShrinkResourcesInReleaseBuilds') ?: 'false'
            shrinkResources enableShrinkResources.toBoolean()
        }
    }
`;

describe("the F-Droid build's native project", () => {
  it("raises only the metaspace of Expo's template, and forbids JDK downloads", () => {
    const properties = [
      { type: "comment" as const, value: "Gradle" },
      { type: "property" as const, key: "org.gradle.jvmargs", value: TEMPLATE_JVM_ARGS },
      { type: "property" as const, key: "android.useAndroidX", value: "true" }
    ];
    expect(withFdroidGradleProperties(properties)).toEqual([
      properties[0],
      { type: "property", key: "org.gradle.jvmargs", value: FDROID_JVM_ARGS },
      properties[2],
      { type: "property", key: "org.gradle.java.installations.auto-download", value: "false" }
    ]);
    expect(FDROID_JVM_ARGS.split(" ")[0]).toBe(TEMPLATE_JVM_ARGS.split(" ")[0]);
  });

  it("refuses properties other than Expo's template's", () => {
    expect(() =>
      withFdroidGradleProperties([
        { type: "property", key: "org.gradle.jvmargs", value: "-Xmx4096m" }
      ])
    ).toThrow(/template value/);
    expect(() => withFdroidGradleProperties([])).toThrow(/template value/);
    expect(() =>
      withFdroidGradleProperties([
        { type: "property", key: "org.gradle.jvmargs", value: TEMPLATE_JVM_ARGS },
        { type: "property", key: "org.gradle.java.installations.auto-download", value: "true" }
      ])
    ).toThrow(/set already/);
  });

  // F-Droid signs its build, or publishes ours when both are the same: each starts unsigned.
  it("leaves the release build unsigned, and the debug build as it is", () => {
    const patched = withUnsignedRelease(TEMPLATE_BUILD_TYPES);
    expect(patched).toBe(`    buildTypes {
        debug {
            signingConfig signingConfigs.debug
        }
        release {
            def enableShrinkResources = findProperty('android.enableShrinkResourcesInReleaseBuilds') ?: 'false'
            shrinkResources enableShrinkResources.toBoolean()
        }
    }
`);
    expect(patched.match(/signingConfig /g)).toHaveLength(1);
  });

  it("refuses a release build signed other than as Expo's template", () => {
    expect(() => withUnsignedRelease("android {}\n")).toThrow(/Expo's template/);
    expect(() => withUnsignedRelease(TEMPLATE_BUILD_TYPES + TEMPLATE_BUILD_TYPES)).toThrow(
      /Expo's template/
    );
  });
});
