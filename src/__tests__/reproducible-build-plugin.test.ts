// plugins/reproducible-build: the production Android builds without the build machine's address,
// nor expo-updates' random id and time. The native build itself is not run by the tests: the text
// the plugin writes is checked here, and the installed React Native and expo-updates sources it
// relies on are read, so that an upgrade that moves them fails `npm run check`.
import type { ExpoConfig } from "expo/config";
import type { ExportedConfig } from "expo/config-plugins";

import withReproducibleBuild, {
  DEV_SERVER_IP,
  FIXED_DEV_SERVER_IP,
  GENERATED_MANIFEST_START,
  fixedManifestStart,
  manifestId,
  reproducibleManifestBlock,
  withFixedDevServerIp,
  withReproducibleManifest
} from "../../plugins/reproducible-build/app.plugin";

declare const __dirname: string;
const { join } = jest.requireActual<{ join(...segments: string[]): string }>("path");
const fs = jest.requireActual<{ readFileSync(file: string, encoding: "utf8"): string }>("fs");
const nodeCrypto = jest.requireActual<{ randomUUID(): string }>("crypto");

const ROOT = join(__dirname, "..", "..");
const read = (...segments: string[]) => fs.readFileSync(join(ROOT, ...segments), "utf8");

const APP_ID = "ch.swissbitcoinpay.checkout";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/;

/** The end of Expo's template's android/app/build.gradle (Expo SDK 58). */
const TEMPLATE_END = `    if (hermesEnabled.toBoolean()) {
        implementation("com.facebook.react:hermes-android")
    } else {
        implementation jscFlavor
    }
}
`;

describe("the dev server's host in a production build", () => {
  it("is fixed once in gradle.properties", () => {
    const properties = [
      { type: "comment" as const, value: "Gradle" },
      { type: "property" as const, key: "android.useAndroidX", value: "true" }
    ];
    const fixed = withFixedDevServerIp(properties);
    expect(fixed).toEqual([
      ...properties,
      { type: "property", key: "reactNativeDevServerIp", value: "localhost" }
    ]);
    expect(() => withFixedDevServerIp(fixed)).toThrow(/reactNativeDevServerIp is set already/);
  });

  // The property is read as is, else the machine's first IPv4 address that is not a loopback one,
  // and written into every variant's resources: a React Native upgrade that renames it would bring
  // the machine's address back into the APK.
  it("is the property React Native's Gradle plugin reads, written into the resources", () => {
    const source = read(
      "node_modules/@react-native/gradle-plugin/react-native-gradle-plugin/src/main/kotlin/com/facebook/react/utils/AgpConfiguratorUtils.kt"
    );
    expect(DEV_SERVER_IP).toBe("reactNativeDevServerIp");
    expect(source).toContain(
      `val devServerIp = project.properties["${DEV_SERVER_IP}"]?.toString() ?: getHostIpAddress()`
    );
    expect(source).toContain('"react_native_dev_server_ip",\n                    devServerIp,');
    // Its own value without a network: what the developer tools use on a device anyway.
    expect(source).toContain(`.firstOrNull() ?: "${FIXED_DEV_SERVER_IP}"`);
  });
});

describe("expo-updates' embedded manifest in a production build", () => {
  // Derived from the build's application id and versionCode only: a rebuild needs no other value.
  it("gets an id in a UUID's form, the same for every build of a version", () => {
    const id = manifestId(APP_ID, 3000005);
    expect(id).toMatch(UUID);
    expect(manifestId(APP_ID, 3000005)).toBe(id);
    // The stores' build of 3.0.5, and an F-Droid APK of it: each its own.
    expect(id).toBe("d712affb-7fed-4349-861f-47823803dd25");
    expect(manifestId(APP_ID, 30000051)).not.toBe(id);
    expect(manifestId(`${APP_ID}.staging`, 3000005)).not.toBe(id);
    expect(() => manifestId("", 1)).toThrow(/No embedded manifest id/);
    expect(() => manifestId("x'y", 1)).toThrow(/No embedded manifest id/);
    expect(() => manifestId(APP_ID, 1.5)).toThrow(/No embedded manifest id/);
  });

  it("is fixed by a block added once to android/app/build.gradle", () => {
    const id = manifestId(APP_ID, 3000005);
    const gradle = withReproducibleManifest(TEMPLATE_END, id);
    expect(gradle.startsWith(TEMPLATE_END)).toBe(true);
    expect(gradle.endsWith(reproducibleManifestBlock(id))).toBe(true);
    expect(() => withReproducibleManifest(gradle, id)).toThrow(/fixed already/);
  });

  // Groovy reads the fixed start in single quotes (no interpolation) and the generated start as a
  // slashy string, the same regular expression as in Java's syntax.
  it("replaces the manifest's start after expo-updates' task, then checks every release build", () => {
    const id = manifestId(APP_ID, 3000005);
    const block = reproducibleManifestBlock(id);
    const fixed = fixedManifestStart(id);
    expect(fixed).toBe(`{"id":"${id}","commitTime":0,"assets":[`);
    expect(block.split(`'${fixed}'.getBytes("US-ASCII")`)).toHaveLength(3);
    expect(block).toContain(`=~ /${GENERATED_MANIFEST_START}/\n`);
    expect(GENERATED_MANIFEST_START).not.toMatch(/[$/]/);
    expect(block).toContain(
      "tasks.named { it ==~ /create\\w+UpdatesResources/ }.configureEach { updatesTask ->\n"
    );
    expect(block).toContain(
      'new File(createTask.assetDir.get().asFile, "app.manifest")\n' +
        "        // A debuggable variant's task writes no manifest.\n" +
        "        if (!embeddedManifest.exists()) return\n"
    );
    expect(block).toContain(
      'tasks.named { it == "assembleRelease" || it == "bundleRelease" }.configureEach { releaseTask ->\n'
    );
    expect(block).toContain(
      'layout.buildDirectory.dir(isBundle ? "outputs/bundle/release" : "outputs/apk/release")'
    );
    expect(block).toContain('isBundle ? "base/assets/app.manifest" : "assets/app.manifest"');
    // Read while the tasks run: the tasks' own values, never the build script's (configuration
    // cache).
    const actions = block.match(/\.doLast \{[\s\S]*?\n {4}\}\n\}/g) ?? [];
    expect(actions).toHaveLength(2);
    for (const action of actions) {
      expect(action).not.toMatch(/\bproject\b|\bfindProperty\b|\blayout\b|\brootDir\b/);
    }
  });

  // createManifestForBuildAsync writes JSON.stringify({ id, commitTime, assets }): the start the
  // block expects, and replaces with the fixed one, the rest as it is.
  it("starts as the installed expo-updates writes it", () => {
    const source = read("node_modules/expo-updates/utils/build/createManifestForBuildAsync.js");
    const literal =
      /\n {4}const manifest = (\{\n {8}id: [^\n]+,\n {8}commitTime: [^\n]+,\n {8}assets: \[\]\n {4}\});\n/.exec(
        source
      );
    expect(literal?.[1]).toBe(
      "{\n" +
        "        id: _crypto().default.randomUUID(),\n" +
        "        commitTime: new Date().getTime(),\n" +
        "        assets: []\n" +
        "    }"
    );
    expect(source).toContain(
      "_fs().default.writeFileSync(_path().default.join(destinationDir, 'app.manifest'), JSON.stringify(manifest));"
    );
    const manifest = new Function("_crypto", `return ${literal?.[1]};`)(() => ({
      default: nodeCrypto
    })) as { assets: unknown[] };
    manifest.assets.push({ name: "café", type: "png" });
    const written = JSON.stringify(manifest);
    const generated = new RegExp(GENERATED_MANIFEST_START).exec(written);
    expect(generated?.index).toBe(0);

    const id = manifestId(APP_ID, 3000005);
    const fixed = fixedManifestStart(id) + written.slice(generated?.[0].length);
    expect(JSON.parse(fixed)).toEqual({ ...manifest, id, commitTime: 0 });
    expect(new RegExp(GENERATED_MANIFEST_START).test(fixed)).toBe(true);
  });

  // The task the block follows, where its manifest is, and that only a variant that is not
  // debuggable gets one, written afresh at every build.
  it("follows the installed expo-updates' Gradle task", () => {
    const plugin = read(
      "node_modules/expo-updates/expo-updates-gradle-plugin/src/main/kotlin/expo/modules/updates/ExpoUpdatesPlugin.kt"
    );
    expect(plugin).toContain(
      'project.tasks.register("create${targetName}UpdatesResources", CreateUpdatesResourcesTask::class.java)'
    );
    expect(plugin).toContain("abstract val assetDir: DirectoryProperty");
    expect(plugin).toContain("assetDir.get().asFile.deleteRecursively()");
    expect(plugin).toContain('add(if (debuggableVariant.get()) "only-fingerprint" else "all")');
    const resources = read("node_modules/expo-updates/utils/build/createUpdatesResources.js");
    expect(resources).toContain(
      "createUpdatesResourcesMode === 'all' ? (0, _createManifestForBuildAsync.createManifestForBuildAsync)("
    );
  });

  // With its updates off (app.config.ts, production), expo-updates reads no embedded manifest:
  // neither the id nor the time it held changes what the app does.
  it("is not read by the production app, whose updates are off", () => {
    const disabled = read(
      "node_modules/expo-updates/android/src/main/java/expo/modules/updates/DisabledUpdatesController.kt"
    );
    expect(disabled).toContain("embeddedUpdate = null,");
    expect(disabled).not.toContain("EmbeddedManifestUtils");
  });
});

describe("the reproducible build plugin", () => {
  it("needs the build's application id and versionCode", () => {
    // As Expo CLI hands it to the plugins.
    const config: ExpoConfig = {
      name: "sattle.me",
      slug: "swiss-bitcoin-pay",
      _internal: { projectRoot: ROOT }
    };
    expect(() => withReproducibleBuild(config)).toThrow(/android\.package and versionCode/);
    expect(() => withReproducibleBuild({ ...config, android: { package: APP_ID } })).toThrow(
      /android\.package and versionCode/
    );
    const planned = withReproducibleBuild({
      ...config,
      android: { package: APP_ID, versionCode: 3000005 }
    });
    expect(Object.keys((planned as ExportedConfig).mods?.android ?? {}).sort()).toEqual([
      "appBuildGradle",
      "gradleProperties"
    ]);
  });
});
