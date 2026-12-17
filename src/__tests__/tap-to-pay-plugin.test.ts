// plugins/tap-to-pay: what Stripe Terminal's SDK (bank card payments, src/lib/tap-to-pay/) needs of
// the native projects, from Expo's template. The template's text is read from the prebuild of a
// project, which the tests do not run: the expected text is the template's, and any other text is
// refused. The manifest and the entitlements are read through Expo's own mod compiler, in this very
// project's prebuild too (Expo's introspection: nothing is written).
import type { ExpoConfig } from "expo/config";
import { AndroidConfig, compileModsAsync, type ExportedConfig } from "expo/config-plugins";

import withTapToPay, {
  FINE_LOCATION,
  KOTLIN_PACKAGES_RULES,
  TAP_TO_PAY_ENTITLEMENT,
  TEMPLATE_ON_CONFIGURATION_CHANGED,
  TEMPLATE_ON_CREATE,
  withFineLocationOnEveryVersion,
  withKotlinPackagesKept,
  withTapToPayApplication,
  withTapToPayEntitlement
} from "../../plugins/tap-to-pay/app.plugin";
import { iosTapToPay } from "../../app.config";

// Node's types are not loaded (tsconfig `types` only lists jest): only what this test needs.
declare const __dirname: string;
const { join } = jest.requireActual<{ join(...segments: string[]): string }>("path");
const { createRequire } = jest.requireActual<{
  createRequire(file: string): (request: string) => unknown;
}>("module");

const ROOT = join(__dirname, "..", "..");

// Expo's config tooling over this project and its modules (plugins, autolinking, a prebuild's
// introspection): about a second here, more on a loaded CI runner. Its budget is the work it does.
jest.setTimeout(60_000);

/** MainApplication.kt of Expo's template (expo-template-bare-minimum, Expo SDK 58). */
const TEMPLATE_MAIN_APPLICATION = `package ch.swissbitcoinpay.checkout

import android.app.Application
import android.content.res.Configuration

import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import com.facebook.react.ReactPackage
import com.facebook.react.ReactHost
import com.facebook.react.common.ReleaseLevel
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint

import expo.modules.ApplicationLifecycleDispatcher
import expo.modules.ExpoReactHostFactory

class MainApplication : Application(), ReactApplication {

  override val reactHost: ReactHost by lazy {
    ExpoReactHostFactory.getDefaultReactHost(
      context = applicationContext,
      packageList =
        PackageList(this).packages.apply {
          // Packages that cannot be autolinked yet can be added manually here, for example:
          // add(MyReactNativePackage())
        }
    )
  }

  override fun onCreate() {
    super.onCreate()
    DefaultNewArchitectureEntryPoint.releaseLevel = try {
      ReleaseLevel.valueOf(BuildConfig.REACT_NATIVE_RELEASE_LEVEL.uppercase())
    } catch (e: IllegalArgumentException) {
      ReleaseLevel.STABLE
    }
    loadReactNative(this)
    ApplicationLifecycleDispatcher.onApplicationCreate(this)
  }

  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    ApplicationLifecycleDispatcher.onConfigurationChanged(this, newConfig)
  }
}
`;

type Manifest = AndroidConfig.Manifest.AndroidManifest;
type Compiled = ExpoConfig & {
  _internal?: {
    modResults?: {
      android?: { manifest?: Manifest };
      ios?: { entitlements?: Record<string, unknown> };
    };
  };
};
type Compile = (
  config: ExpoConfig,
  options: {
    projectRoot: string;
    platforms: string[];
    introspect: boolean;
    assertMissingModProviders: boolean;
  }
) => Promise<ExpoConfig>;

// Expo's prebuild as Node runs it: it loads app.config.ts and the plugins with its own loader.
const fromRoot = createRequire(join(ROOT, "package.json"));
const { getPrebuildConfigAsync } = fromRoot("@expo/prebuild-config") as {
  getPrebuildConfigAsync(
    projectRoot: string,
    props: { platforms: string[] }
  ): Promise<{ exp: ExpoConfig }>;
};
const nodeConfigPlugins = fromRoot("@expo/config-plugins") as { compileModsAsync: Compile };

/** What a prebuild of `config` writes, by Expo's introspection. */
async function introspect(
  config: ExpoConfig,
  projectRoot: string,
  compile: Compile = compileModsAsync as unknown as Compile
) {
  const compiled = (await compile(config, {
    projectRoot,
    platforms: ["android", "ios"],
    introspect: true,
    assertMissingModProviders: false
  })) as Compiled;
  return {
    manifest: compiled._internal?.modResults?.android?.manifest,
    entitlements: compiled._internal?.modResults?.ios?.entitlements
  };
}

/** The precise location's declarations of `manifest`. */
function fineLocation(manifest: Manifest | undefined) {
  return (manifest?.manifest["uses-permission"] ?? [])
    .filter((permission) => permission.$["android:name"] === FINE_LOCATION)
    .map((permission) => permission.$);
}

/** A bare app declaring the location as app.config.ts does (a new one each time). */
const bare = (): ExpoConfig => ({
  name: "sattle.me",
  slug: "sattleme",
  android: {
    package: "ch.swissbitcoinpay.checkout",
    permissions: ["android.permission.ACCESS_COARSE_LOCATION", FINE_LOCATION]
  },
  ios: { bundleIdentifier: "ch.swissbitcoinpay.checkout" }
});
/** Read from no project: the plugin's own directory has no android/ nor ios/. */
const NO_PROJECT = join(ROOT, "plugins", "tap-to-pay");

/**
 * `config` with the plugin, then Expo's own plugin of `android.permissions`, as a prebuild applies
 * them: the app's plugins first, Expo's after (getPrebuildConfigAsync), whose changes run first.
 */
const prebuilt = (props: { android: boolean; iosEntitlement: boolean }) =>
  AndroidConfig.Permissions.withPermissions(withTapToPay(bare(), props));

describe("Tap to Pay's MainApplication", () => {
  const patched = withTapToPayApplication(TEMPLATE_MAIN_APPLICATION);

  // Stripe's process starts the Application too: nothing of the app runs there, before anything
  // else; Stripe's SDK learns the app's lifecycle in the app's own process.
  it("skips the app's start in Stripe's Tap to Pay process, then tells Stripe's SDK", () => {
    expect(patched).toContain(`  override fun onCreate() {
    super.onCreate()
    // Stripe's Tap to Pay process (plugins/tap-to-pay): nothing of the app starts there.
    if (TapToPay.isInTapToPayProcess()) return
    TerminalApplicationDelegate.onCreate(this)
    DefaultNewArchitectureEntryPoint.releaseLevel = try {
`);
    const guard = patched.indexOf("if (TapToPay.isInTapToPayProcess()) return");
    for (const start of [
      "TerminalApplicationDelegate.onCreate(this)",
      "loadReactNative(this)",
      "ApplicationLifecycleDispatcher.onApplicationCreate(this)"
    ]) {
      expect({ start, afterGuard: patched.indexOf(start) > guard }).toEqual({
        start,
        afterGuard: true
      });
    }
    expect(patched).toContain(
      "import com.facebook.react.ReactApplication\n" +
        "import com.stripeterminalreactnative.TapToPay\n" +
        "import com.stripeterminalreactnative.TerminalApplicationDelegate\n"
    );
  });

  // Expo's dispatcher would create its listeners at the first change of configuration.
  it("keeps Expo's listeners out of Stripe's process when the configuration changes", () => {
    expect(patched).toContain(`  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    // Stripe's Tap to Pay process (plugins/tap-to-pay): nothing of the app starts there.
    if (TapToPay.isInTapToPayProcess()) return
    ApplicationLifecycleDispatcher.onConfigurationChanged(this, newConfig)
  }
`);
  });

  it("changes nothing else of the template", () => {
    const removed = patched
      .replace(
        "import com.stripeterminalreactnative.TapToPay\n" +
          "import com.stripeterminalreactnative.TerminalApplicationDelegate\n",
        ""
      )
      .replaceAll(
        "    // Stripe's Tap to Pay process (plugins/tap-to-pay): nothing of the app starts there.\n" +
          "    if (TapToPay.isInTapToPayProcess()) return\n",
        ""
      )
      .replace("    TerminalApplicationDelegate.onCreate(this)\n", "");
    expect(removed).toBe(TEMPLATE_MAIN_APPLICATION);
  });

  it("refuses a MainApplication other than Expo's template, or changed already", () => {
    expect(() => withTapToPayApplication(patched)).toThrow(/not Expo's template/);
    expect(() =>
      withTapToPayApplication(
        TEMPLATE_MAIN_APPLICATION.replace(
          "    loadReactNative(this)\n",
          "    loadReactNative(this)\n    SomethingElse.start(this)\n"
        )
      )
    ).toThrow(/onCreate is not Expo's template/);
    expect(() =>
      withTapToPayApplication(
        TEMPLATE_MAIN_APPLICATION.replace(TEMPLATE_ON_CONFIGURATION_CHANGED, "")
      )
    ).toThrow(/onConfigurationChanged is not Expo's template/);
    expect(() => withTapToPayApplication(TEMPLATE_MAIN_APPLICATION + TEMPLATE_ON_CREATE)).toThrow(
      /onCreate is not Expo's template/
    );
  });
});

describe("Tap to Pay's Android manifest", () => {
  const manifest = (permissions: Record<string, string>[]): Manifest => ({
    manifest: {
      $: { "xmlns:android": "http://schemas.android.com/apk/res/android" },
      "uses-permission": permissions.map(($) => ({ $ }) as { $: { "android:name": string } }),
      queries: []
    }
  });

  // Stripe's library declares it up to Android 11 only, which the manifest merger would give the
  // app's own declaration.
  it("declares the precise location on every Android version", () => {
    const patched = withFineLocationOnEveryVersion(
      manifest([
        { "android:name": "android.permission.ACCESS_COARSE_LOCATION" },
        { "android:name": FINE_LOCATION }
      ])
    );
    expect(fineLocation(patched)).toEqual([
      { "android:name": FINE_LOCATION, "tools:remove": "android:maxSdkVersion" }
    ]);
    expect(patched.manifest.$["xmlns:tools"]).toBe("http://schemas.android.com/tools");
    expect(patched.manifest["uses-permission"]?.[0].$).toEqual({
      "android:name": "android.permission.ACCESS_COARSE_LOCATION"
    });
  });

  it("refuses a manifest without the precise location once, or with its attributes set", () => {
    expect(() => withFineLocationOnEveryVersion(manifest([]))).toThrow(/not declared once/);
    expect(() =>
      withFineLocationOnEveryVersion(
        manifest([{ "android:name": FINE_LOCATION }, { "android:name": FINE_LOCATION }])
      )
    ).toThrow(/not declared once/);
    expect(() =>
      withFineLocationOnEveryVersion(
        manifest([{ "android:name": FINE_LOCATION, "android:maxSdkVersion": "30" }])
      )
    ).toThrow(/other attributes/);
  });
});

describe("Tap to Pay's iOS entitlement", () => {
  it("adds Apple's Tap to Pay on iPhone entitlement, once", () => {
    const groups = { "com.apple.security.application-groups": ["group.x"] };
    expect(withTapToPayEntitlement(groups)).toEqual({
      ...groups,
      "com.apple.developer.proximity-reader.payment.acceptance": true
    });
    expect(TAP_TO_PAY_ENTITLEMENT).toBe("com.apple.developer.proximity-reader.payment.acceptance");
    expect(() => withTapToPayEntitlement(withTapToPayEntitlement(groups))).toThrow(/set already/);
  });
});

describe("R8's rules for Stripe's Android SDK", () => {
  const TEMPLATE_RULES =
    "# Add project specific ProGuard rules here.\n" +
    "-keep class com.swmansion.reanimated.** { *; }\n" +
    "\n" +
    "# Add any project specific keep options here:\n";

  // Stripe's library keeps package-private parts of the Kotlin standard library's multi-file
  // classes: without this rule, R8 moves a part between two of them to another package, which
  // Android refuses to load at every start of the stores' release builds. Kotlin's packages are
  // kept, nothing more.
  it("keeps the Kotlin standard library's classes in their packages, once", () => {
    expect(KOTLIN_PACKAGES_RULES).toMatch(/^-keeppackagenames kotlin,kotlin\.\*\*$/m);
    expect(KOTLIN_PACKAGES_RULES.split("\n").filter((line) => line.startsWith("-"))).toEqual([
      "-keeppackagenames kotlin,kotlin.**"
    ]);
    const rules = withKotlinPackagesKept(TEMPLATE_RULES);
    expect(rules).toBe(`${TEMPLATE_RULES}\n${KOTLIN_PACKAGES_RULES}`);
    expect(withKotlinPackagesKept(TEMPLATE_RULES.trimEnd())).toBe(rules);
    expect(() => withKotlinPackagesKept(rules)).toThrow(/there already/);
  });
});

describe("the tap-to-pay plugin", () => {
  it("changes the Android app and the iOS entitlements only as its options say", async () => {
    const both = await introspect(prebuilt({ android: true, iosEntitlement: true }), NO_PROJECT);
    expect(fineLocation(both.manifest)).toEqual([
      { "android:name": FINE_LOCATION, "tools:remove": "android:maxSdkVersion" }
    ]);
    expect(both.entitlements?.[TAP_TO_PAY_ENTITLEMENT]).toBe(true);

    const none = await introspect(prebuilt({ android: false, iosEntitlement: false }), NO_PROJECT);
    expect(fineLocation(none.manifest)).toEqual([{ "android:name": FINE_LOCATION }]);
    expect(none.entitlements).not.toHaveProperty(TAP_TO_PAY_ENTITLEMENT);

    // MainApplication is not introspected: its mod is there for Android only.
    const mods = (config: ExportedConfig) => Object.keys(config.mods?.android ?? {});
    expect(mods(withTapToPay(bare(), { android: true, iosEntitlement: false }))).toContain(
      "mainApplication"
    );
    expect(mods(withTapToPay(bare(), { android: false, iosEntitlement: true }))).not.toContain(
      "mainApplication"
    );
    // R8's rules (proguard-rules.pro, KOTLIN_PACKAGES_RULES): a file of the Android project only.
    expect(mods(withTapToPay(bare(), { android: true, iosEntitlement: false }))).toContain(
      "dangerous"
    );
    expect(mods(withTapToPay(bare(), { android: false, iosEntitlement: true }))).not.toContain(
      "dangerous"
    );
  });

  it("refuses to guess its options", () => {
    const plugin = withTapToPay as unknown as (config: ExpoConfig, props?: unknown) => ExpoConfig;
    expect(() => plugin(bare())).toThrow(/are required/);
    expect(() => plugin(bare(), { android: true })).toThrow(/are required/);
  });

  // This project's prebuild (the stores' staging build, the environment's default: Node's own
  // environment, which a test cannot change), Expo's automatic plugins included: the location the
  // app declares (app.config.ts) is there when the plugin reads the manifest. The F-Droid build
  // passes `android: false` (app-config.test.ts).
  it("declares the precise location on every version in this project's prebuild", async () => {
    const { exp } = await getPrebuildConfigAsync(ROOT, { platforms: ["android", "ios"] });
    const { manifest, entitlements } = await introspect(
      exp,
      ROOT,
      nodeConfigPlugins.compileModsAsync
    );
    expect(fineLocation(manifest)).toEqual([
      { "android:name": FINE_LOCATION, "tools:remove": "android:maxSdkVersion" }
    ]);
    expect(manifest?.manifest.$["xmlns:tools"]).toBe("http://schemas.android.com/tools");
    // The staging app (APP_VARIANT's default), signed for development: Apple's grant covers it.
    expect(entitlements?.[TAP_TO_PAY_ENTITLEMENT] === true).toBe(iosTapToPay("staging"));
  });
});
