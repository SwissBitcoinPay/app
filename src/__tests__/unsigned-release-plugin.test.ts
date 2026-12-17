// plugins/unsigned-release: the release of an APK of our F-Droid repository left unsigned, from
// Expo's template. The template's text is read from the prebuild of a project (its android/), which
// the tests do not run: the expected text is the template's, and any other text is refused.
import { withUnsignedRelease } from "../../plugins/unsigned-release/app.plugin";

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

describe("the unsigned release", () => {
  // The release signs it with the F-Droid key: it starts unsigned.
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
