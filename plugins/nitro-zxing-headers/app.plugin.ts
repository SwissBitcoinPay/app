import { withPodfile, type ConfigPlugin } from "expo/config-plugins";

/*
 * The iOS pod of the code scanner, VisionCameraZxing (react-native-nitro-zxing), turns Xcode's
 * header maps off and lets its target find NitroModules' headers through NitroModules' cpp/ folder
 * only (its podspec's HEADER_SEARCH_PATHS). NitroModules' module, which the pod imports, has an
 * umbrella header that also imports NitroModules' Apple headers (ArrayBufferHolder.hpp, …), in its
 * apple/ folder: Xcode's scan of the pod's module dependencies finds none of them, and the build
 * fails ("'ArrayBufferHolder.hpp' file not found … could not build module 'NitroModules'"). This
 * adds that folder to the pod target's search paths, after the podspec's own (`$(inherited)`),
 * found with Node from the Podfile's folder, as the Podfile finds Expo and React Native; `pod
 * install` fails if the header is not there (another NitroModules layout) or if the Pods project
 * has no such target, rather than leave Xcode to fail as before.
 */

/** Marks the lines this plugin adds to the Podfile's `post_install`: added once. */
export const MARK = "# nitro-zxing-headers (plugins/nitro-zxing-headers)";

/** The pod whose target gets NitroModules' Apple headers. */
export const POD_TARGET = "VisionCameraZxing";

/** Where the lines go: the start of the Podfile's `post_install`, as Expo's template writes it. */
export const ANCHOR = "  post_install do |installer|\n";

export const POST_INSTALL = `    ${MARK}
    nitro_modules_apple = File.join(File.dirname(\`node --print "require.resolve('react-native-nitro-modules/package.json')"\`.strip), 'apple')
    raise "NitroModules' Apple headers are not in #{nitro_modules_apple}" unless File.exist?(File.join(nitro_modules_apple, 'core', 'core', 'ArrayBufferHolder.hpp'))
    nitro_zxing_targets = installer.pods_project.targets.select { |target| target.name == '${POD_TARGET}' }
    raise "No ${POD_TARGET} target in the Pods project" if nitro_zxing_targets.empty?
    nitro_zxing_targets.each do |target|
      target.build_configurations.each do |build_configuration|
        build_configuration.build_settings['HEADER_SEARCH_PATHS'] =
          ['$(inherited)', "\\"#{nitro_modules_apple}/**\\""]
      end
    end
`;

/**
 * `podfile` with POST_INSTALL at the start of its `post_install`, once: a Podfile that has it
 * already (a prebuild over an existing ios/) is returned as it is. Throws without a single
 * `post_install` as Expo's template writes it.
 */
export function withNitroZxingHeaders(podfile: string): string {
  if (podfile.includes(MARK)) return podfile;
  const at = podfile.indexOf(ANCHOR);
  if (at === -1 || podfile.indexOf(ANCHOR, at + ANCHOR.length) !== -1) {
    throw new Error("ios/Podfile: no single `post_install`, as Expo's template writes it.");
  }
  const end = at + ANCHOR.length;
  return podfile.slice(0, end) + POST_INSTALL + podfile.slice(end);
}

const withNitroZxingHeadersPlugin: ConfigPlugin = (config) =>
  withPodfile(config, (config) => {
    config.modResults.contents = withNitroZxingHeaders(config.modResults.contents);
    return config;
  });

export default withNitroZxingHeadersPlugin;
