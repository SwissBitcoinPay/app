// plugins/nitro-zxing-headers: the code scanner's iOS pod (VisionCameraZxing) gets NitroModules'
// Apple headers, without which Xcode cannot build NitroModules' module for it. Read as text: the
// iOS build itself is not run by the tests.
import appConfig from "../../app.config";
import {
  ANCHOR,
  MARK,
  POD_TARGET,
  POST_INSTALL,
  withNitroZxingHeaders
} from "../../plugins/nitro-zxing-headers/app.plugin";
import { withEnv } from "../../jest/env";

declare const __dirname: string;
const { join } = jest.requireActual<{ join(...segments: string[]): string }>("path");
const fs = jest.requireActual<{
  readFileSync(file: string, encoding: "utf8"): string;
  existsSync(file: string): boolean;
}>("fs");

const ROOT = join(__dirname, "..", "..");
const PLUGIN = "./plugins/nitro-zxing-headers/app.plugin";

/** The end of Expo's Podfile template, as `expo prebuild` writes it for this app. */
const PODFILE =
  "target 'sattleme' do\n" +
  "  use_expo_modules!\n" +
  "  post_install do |installer|\n" +
  "    react_native_post_install(\n" +
  "      installer,\n" +
  "      config[:reactNativePath],\n" +
  "      :mac_catalyst_enabled => false,\n" +
  "    )\n" +
  "  end\n" +
  "end\n";

const plugins = (env: Record<string, string | undefined>) =>
  withEnv(
    { APP_VARIANT: "production", APP_DISTRIBUTION: undefined, EAS_BUILD: undefined, ...env },
    () => appConfig({ config: {} } as Parameters<typeof appConfig>[0]).plugins ?? []
  );

describe("NitroModules' Apple headers for the code scanner's iOS pod", () => {
  it("are added in the production and staging apps", () => {
    expect(plugins({})).toContain(PLUGIN);
    expect(plugins({ APP_VARIANT: "staging" })).toContain(PLUGIN);
  });

  it("go at the start of the Podfile's post_install, once", () => {
    const patched = withNitroZxingHeaders(PODFILE);
    expect(patched).toBe(PODFILE.replace(ANCHOR, ANCHOR + POST_INSTALL));
    expect(patched.indexOf(POST_INSTALL)).toBeLessThan(
      patched.indexOf("react_native_post_install")
    );
    // A prebuild over an existing ios/: the Podfile has them already.
    expect(withNitroZxingHeaders(patched)).toBe(patched);
    expect(patched.split(MARK)).toHaveLength(2);
  });

  it("refuse a Podfile without a single post_install as Expo's template writes it", () => {
    expect(() => withNitroZxingHeaders("target 'sattleme' do\nend\n")).toThrow(/post_install/);
    expect(() => withNitroZxingHeaders(PODFILE + PODFILE)).toThrow(/post_install/);
  });

  it("are given to that pod's target only, after its podspec's own search paths", () => {
    expect(POD_TARGET).toBe("VisionCameraZxing");
    expect(POST_INSTALL).toContain(`.select { |target| target.name == '${POD_TARGET}' }`);
    // Without that target, `pod install` stops: the change can never be left out unseen.
    expect(POST_INSTALL).toContain(
      `raise "No ${POD_TARGET} target in the Pods project" if nitro_zxing_targets.empty?`
    );
    expect(POST_INSTALL).toContain(`['$(inherited)', "\\"#{nitro_modules_apple}/**\\""]`);
  });

  // The cause, in the installed packages: when VisionCameraZxing finds NitroModules' Apple headers
  // by itself, or NitroModules moves them, this fails and the plugin goes (or follows them).
  it("are still missing from the pod's own search paths", () => {
    const zxing = fs.readFileSync(
      join(ROOT, "node_modules/react-native-nitro-zxing/VisionCameraZxing.podspec"),
      "utf8"
    );
    expect(zxing).toContain(`s.name         = "${POD_TARGET}"`);
    expect(zxing).toContain('"USE_HEADERMAP" => "NO"');
    expect(zxing).toContain("nitro_modules_cpp_dir}/**");
    expect(zxing).not.toMatch(/apple/);
    const nitro = fs.readFileSync(
      join(ROOT, "node_modules/react-native-nitro-modules/NitroModules.podspec"),
      "utf8"
    );
    expect(nitro).toContain('"apple/core/core/ArrayBufferHolder.hpp"');
    expect(
      fs.existsSync(
        join(ROOT, "node_modules/react-native-nitro-modules/apple/core/core/ArrayBufferHolder.hpp")
      )
    ).toBe(true);
  });
});
