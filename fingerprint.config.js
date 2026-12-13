// https://docs.expo.dev/versions/v58.0.0/sdk/fingerprint/
// The staging runtime version is this fingerprint (app.config.ts), computed for each platform: a
// change to a platform's fingerprint starts a new EAS staging build of that platform, billed per
// build, and its installed staging apps stop receiving updates until testers reinstall. Most
// sources count for both platforms (the Expo config, the extra sources below); a platform's own
// native code (modules/*/android, modules/*/ios) counts for that platform only. It holds only what an update cannot carry (native code, native
// packages' versions, the resolved Expo config, the staging build profile), never the app's own
// TypeScript: src/__tests__/native-fingerprint.test.ts computes it and checks that.
const { SourceSkips } = require("expo/fingerprint");

const eas = require("./eas.json");

// Raise it to start a staging build of both platforms without any native change. The iOS card
// notification extension's JavaScript (scripts/extension-engine.js) is bundled into the native
// build and takes no update: a change that must reach the extension on staging devices raises it.
const STAGING_NATIVE_BUILD = 2;

/** @type {import("expo/fingerprint").Config} */
module.exports = {
  // Expo SDK 58's default, said here: a package of node_modules (native module, config plugin) is
  // hashed by its name and version, not its files, so the Breez SDK's binaries, downloaded by its
  // postinstall, do not count; the app's own modules (modules/) and plugins (plugins/) are hashed
  // by their files. Its own source skips are replaced by these: package.json `scripts` (tooling,
  // e.g. the pinned expo-doctor), .gitignore (android/ and ios/ are generated, so it holds no
  // native project rules), the app's version and build numbers (a staging binary keeps its own;
  // the app shows the version of the JavaScript it runs, src/lib/app-info.ts) and eas.json, whose
  // staging build profile is added below on its own.
  preset: "balanced",
  sourceSkips:
    SourceSkips.PackageJsonScriptsAll |
    SourceSkips.GitIgnore |
    SourceSkips.ExpoConfigVersions |
    SourceSkips.EasJson,
  // Native files the fingerprint does not find by itself. Of the expo-splash-screen options, it
  // hashes the images, not `android.drawable` (@expo/fingerprint, sourcer/Expo.js): without this,
  // a change to the drawable would only reach staging apps as an update, which cannot change it.
  // src/__tests__/app-config.test.ts checks that they are the drawables of app.config.ts.
  extraSources: [
    {
      type: "file",
      filePath: "assets/images/splash-logo-android.xml",
      reasons: ["expo-splash-screen android.drawable"]
    },
    {
      type: "file",
      filePath: "assets/images/splash-logo-android-dark.xml",
      reasons: ["expo-splash-screen android.drawable.darkIcon"]
    },
    // The iOS notification service extension's Swift files and podspecs, which its plugin copies
    // into ios/: of a local plugin, the fingerprint hashes the plugin's own file only. Without
    // this, a change to them would reach staging apps as an update, which cannot carry native
    // code. Sources are not per platform: such a change also starts an Android staging build.
    {
      type: "dir",
      filePath: "plugins/card-notification-extension",
      reasons: ["card notification extension"]
    },
    // Where the card items and files are, which the extension reads too: an update of the app that
    // looks for them elsewhere (before they moved into the app group) never reaches a build that
    // moved them, nor the reverse (src/lib/card/card-keychain.ts, card-files.ts).
    ...[
      "src/lib/card/app-group.ts",
      "src/lib/card/app-group-name.ts",
      "src/lib/card/card-keychain.ts",
      "src/lib/card/card-files.ts",
      "src/lib/card/extension-dir.ts",
      // What the extension records of its card payments, which the app reads.
      "src/lib/card/extension-records.ts",
      // The device's relays, moved to the card items (read by the extension).
      "src/lib/relays/store.ts",
      // The device's profiles, with the card items: the extension reads the account's slot, where
      // its relays are (src/lib/profiles/).
      "src/lib/profiles/slots.ts",
      "src/lib/profiles/registry-format.ts",
      "src/lib/profiles/registry-store.ts",
      "src/lib/profiles/account-slot.ts",
      "src/features/rescue/traces.ts"
    ].map((filePath) => ({ type: "file", filePath, reasons: ["card shared storage"] })),
    // What bundles the extension's JavaScript at prebuild, run by the extension's config plugin.
    { type: "file", filePath: "scripts/extension-engine.js", reasons: ["extension engine"] },
    // The staging build profile, the only part of eas.json a staging build is made with (`base`,
    // which it extends): submit settings, the production profile and the CLI's do not count.
    {
      type: "contents",
      id: "easJson:staging",
      contents: JSON.stringify({ base: eas.build.base, staging: eas.build.staging }),
      reasons: ["eas.json staging build profile"]
    },
    {
      type: "contents",
      id: "stagingNativeBuild",
      contents: String(STAGING_NATIVE_BUILD),
      reasons: ["staging native build number"]
    }
  ]
};
