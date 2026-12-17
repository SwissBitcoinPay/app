import {
  withAppBuildGradle,
  withGradleProperties,
  withPlugins,
  type AndroidConfig,
  type ConfigPlugin
} from "expo/config-plugins";

/*
 * The production Android builds (the stores' AAB, built by EAS, and our F-Droid repository's APKs)
 * without what depends on the machine that builds them: two builds of a commit give the same
 * bytes, wherever they run, and anyone can rebuild the published app from its sources and compare
 * (reproducible builds). Each change expects the text of Expo's template exactly, or fails the
 * prebuild.
 */

// Node's types are not loaded (tsconfig `types` only lists jest), and loading them would expose
// Node APIs to app code, which runs on Hermes: only what this plugin needs is typed here. Expo
// evaluates this file as CommonJS (@expo/require-utils).
declare function require(id: "crypto"): {
  createHash(algorithm: "sha256"): {
    update(text: string): { digest(encoding: "hex"): string };
  };
};
const crypto = require("crypto");

/*
 * React Native's Gradle plugin writes the dev server's host into every variant's resources
 * (`react_native_dev_server_ip`, AgpConfiguratorUtils.configureDevServerLocation): this property,
 * or else the build machine's first IPv4 address that is not a loopback one. Only the developer
 * tools read it (AndroidInfoHelpers), which a release build does not have; `localhost` is their
 * own default on a device, and the property's value when the machine has no network.
 */
export const DEV_SERVER_IP = "reactNativeDevServerIp";
export const FIXED_DEV_SERVER_IP = "localhost";

/** `properties` (gradle.properties) with the dev server's host fixed, once. */
export function withFixedDevServerIp(
  properties: AndroidConfig.Properties.PropertiesItem[]
): AndroidConfig.Properties.PropertiesItem[] {
  if (properties.some((item) => item.type === "property" && item.key === DEV_SERVER_IP)) {
    throw new Error(`gradle.properties: ${DEV_SERVER_IP} is set already.`);
  }
  return [...properties, { type: "property", key: DEV_SERVER_IP, value: FIXED_DEV_SERVER_IP }];
}

/*
 * expo-updates embeds a manifest in every build whose variant is not debuggable
 * (assets/app.manifest, its Gradle task create<Variant>UpdatesResources): a random id and the
 * time of the build, then the embedded assets. Written by JSON.stringify of
 * { id, commitTime, assets } (utils/build/createManifestForBuildAsync.js), it always starts with
 * this text. The production app's updates are off (app.config.ts): expo-updates then reads
 * neither value (DisabledUpdatesController), and both are replaced by fixed ones.
 */
export const GENERATED_MANIFEST_START = String.raw`^\{"id":"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}","commitTime":\d+,"assets":\[`;

/**
 * The embedded manifest's id for an app's build: derived from what tells it apart from every other
 * build (its application id and versionCode), in a UUID's form, as expo-updates reads it
 * (EmbeddedUpdate.kt). Nothing from outside the sources: a rebuild needs no other value.
 */
export function manifestId(applicationId: string, versionCode: number): string {
  if (!/^[A-Za-z][\w.]*$/.test(applicationId) || !Number.isSafeInteger(versionCode)) {
    throw new Error(`No embedded manifest id for ${applicationId} ${versionCode}.`);
  }
  const digest = crypto
    .createHash("sha256")
    .update(`expo-updates embedded manifest ${applicationId} ${versionCode}`)
    .digest("hex");
  return (
    `${digest.slice(0, 8)}-${digest.slice(8, 12)}-4${digest.slice(13, 16)}-` +
    `8${digest.slice(17, 20)}-${digest.slice(20, 32)}`
  );
}

/** The start of the embedded manifest once fixed: its id, and a commitTime of 0. */
export function fixedManifestStart(id: string): string {
  return `{"id":"${id}","commitTime":0,"assets":[`;
}

const MARKER =
  "// expo-updates' embedded manifest the same at every build (plugins/reproducible-build).";

/**
 * The text added to android/app/build.gradle. After each create<Variant>UpdatesResources task
 * whose output holds a manifest, the manifest's start is replaced by the fixed one, the rest of its
 * bytes kept as they are; a start other than GENERATED_MANIFEST_START fails the build. Then
 * assembleRelease and bundleRelease fail unless every APK or AAB they leave holds the fixed
 * manifest: if expo-updates renamed its task, or wrote the manifest elsewhere, no release is made
 * with a manifest of its machine and time. No value of the build script is read while the tasks
 * run (Gradle's configuration cache).
 */
export function reproducibleManifestBlock(id: string): string {
  const fixed = fixedManifestStart(id);
  // Local names of their own: Groovy refuses a closure's variable named as one of the script's.
  return (
    `\n${MARKER}\n` +
    "tasks.named { it ==~ /create\\w+UpdatesResources/ }.configureEach { updatesTask ->\n" +
    "    updatesTask.doLast { createTask ->\n" +
    '        def embeddedManifest = new File(createTask.assetDir.get().asFile, "app.manifest")\n' +
    "        // A debuggable variant's task writes no manifest.\n" +
    "        if (!embeddedManifest.exists()) return\n" +
    "        byte[] manifestBytes = embeddedManifest.bytes\n" +
    '        def manifestHead = new String(manifestBytes, 0, Math.min(manifestBytes.length, 256), "ISO-8859-1")\n' +
    `        def generatedStart = manifestHead =~ /${GENERATED_MANIFEST_START}/\n` +
    "        if (!generatedStart.find()) {\n" +
    '            throw new GradleException("${embeddedManifest}: not the manifest expo-updates writes, " +\n' +
    '                "its id and commitTime cannot be fixed (plugins/reproducible-build).")\n' +
    "        }\n" +
    "        def fixedManifest = new ByteArrayOutputStream(manifestBytes.length)\n" +
    `        fixedManifest.write('${fixed}'.getBytes("US-ASCII"))\n` +
    "        fixedManifest.write(manifestBytes, generatedStart.end(), manifestBytes.length - generatedStart.end())\n" +
    "        embeddedManifest.bytes = fixedManifest.toByteArray()\n" +
    "    }\n" +
    "}\n" +
    'tasks.named { it == "assembleRelease" || it == "bundleRelease" }.configureEach { releaseTask ->\n' +
    '    def isBundle = releaseTask.name == "bundleRelease"\n' +
    '    def releaseOutputs = layout.buildDirectory.dir(isBundle ? "outputs/bundle/release" : "outputs/apk/release")\n' +
    "    releaseTask.doLast { finishedTask ->\n" +
    '        def manifestEntry = isBundle ? "base/assets/app.manifest" : "assets/app.manifest"\n' +
    `        byte[] expectedStart = '${fixed}'.getBytes("US-ASCII")\n` +
    '        def releaseArchives = releaseOutputs.get().asFile.listFiles()?.findAll { it.name.endsWith(isBundle ? ".aab" : ".apk") }\n' +
    "        if (!releaseArchives) {\n" +
    '            throw new GradleException("${finishedTask.name}: no build in ${releaseOutputs.get().asFile} (plugins/reproducible-build).")\n' +
    "        }\n" +
    "        releaseArchives.each { releaseArchive ->\n" +
    "            def archiveZip = new java.util.zip.ZipFile(releaseArchive)\n" +
    "            try {\n" +
    "                def packagedManifest = archiveZip.getEntry(manifestEntry)\n" +
    "                byte[] packagedStart = packagedManifest == null ? new byte[0] : archiveZip.getInputStream(packagedManifest).withCloseable { it.readNBytes(expectedStart.length) }\n" +
    "                if (!Arrays.equals(packagedStart, expectedStart)) {\n" +
    '                    throw new GradleException("${releaseArchive.name}: its ${manifestEntry} is not the fixed one " +\n' +
    '                        "(plugins/reproducible-build): expo-updates may have renamed its task.")\n' +
    "                }\n" +
    "            } finally {\n" +
    "                archiveZip.close()\n" +
    "            }\n" +
    "        }\n" +
    "    }\n" +
    "}\n"
  );
}

/** `gradle` (android/app/build.gradle) with the embedded manifest fixed, once. */
export function withReproducibleManifest(gradle: string, id: string): string {
  if (gradle.includes(MARKER)) {
    throw new Error("android/app/build.gradle: the embedded manifest is fixed already.");
  }
  return `${gradle.trimEnd()}\n${reproducibleManifestBlock(id)}`;
}

const withReproducibleBuild: ConfigPlugin = (config) => {
  const applicationId = config.android?.package;
  const versionCode = config.android?.versionCode;
  if (!applicationId || versionCode === undefined) {
    throw new Error("plugins/reproducible-build: android.package and versionCode are required.");
  }
  const id = manifestId(applicationId, versionCode);
  return withPlugins(config, [
    (config) =>
      withGradleProperties(config, (config) => {
        config.modResults = withFixedDevServerIp(config.modResults);
        return config;
      }),
    (config) =>
      withAppBuildGradle(config, (config) => {
        if (config.modResults.language !== "groovy") {
          throw new Error("android/app/build.gradle is not Groovy, as Expo's template.");
        }
        config.modResults.contents = withReproducibleManifest(config.modResults.contents, id);
        return config;
      })
  ]);
};

export default withReproducibleBuild;
