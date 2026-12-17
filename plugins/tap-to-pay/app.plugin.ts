import {
  AndroidConfig,
  withAndroidManifest,
  withEntitlementsPlist,
  withMainApplication,
  type ConfigPlugin
} from "expo/config-plugins";

/*
 * Bank card payments on the phone itself: Stripe Terminal's Tap to Pay
 * (@stripe/stripe-terminal-react-native, src/lib/tap-to-pay/). What its native code needs, in place
 * of the package's own config plugin, which writes its own texts over the app's iOS usage
 * descriptions (app.config.ts: the location's, the local network's) and adds Bluetooth's. Each
 * change expects the text of Expo's template exactly: if the template changes, the prebuild stops
 * here.
 *
 * - Android, the stores' build only (the F-Droid build has no Stripe code:
 *   scripts/fdroid-prepare.js): MainApplication starts nothing of the app in Stripe's Tap to Pay
 *   process, and tells Stripe's SDK of the app's lifecycle in the app's own; the precise location
 *   is declared for every Android version, not up to Android 11 only as Stripe's library has it.
 * - iOS: Apple's Tap to Pay on iPhone entitlement, in a build its variant's grant covers
 *   (app.config.ts, IOS_TAP_TO_PAY_GRANTS).
 *
 * Nothing else: Expo SDK 58's Android toolchain is the one Stripe's Android SDK 6 asks for at least
 * (React Native's version catalog: Kotlin Gradle plugin 2.2.0, compileSdk 37; Stripe: 2.2.0 and
 * 35), and Expo's template does not turn Jetifier on, for which Stripe's plugin sets an ignore list.
 */

export type TapToPayProps = {
  /** MainApplication and the manifest of the Android app, for Stripe's Android SDK. */
  android: boolean;
  /** Apple's Tap to Pay on iPhone entitlement in the iOS app. */
  iosEntitlement: boolean;
};

/** Apple's Tap to Pay on iPhone entitlement (ProximityReader's payment acceptance). */
export const TAP_TO_PAY_ENTITLEMENT = "com.apple.developer.proximity-reader.payment.acceptance";

/** `entitlements` (the app's .entitlements) with Apple's Tap to Pay on iPhone entitlement, once. */
export function withTapToPayEntitlement<T extends object>(entitlements: T): T {
  if (TAP_TO_PAY_ENTITLEMENT in entitlements) {
    throw new Error(`The app's entitlements: ${TAP_TO_PAY_ENTITLEMENT} is set already.`);
  }
  return { ...entitlements, [TAP_TO_PAY_ENTITLEMENT]: true };
}

/*
 * Stripe's Tap to Pay runs its payment screens and services in a process of their own
 * (`:stripetaptopay`, the `android:process` of its library's manifest), a second instance of the
 * app: Android creates its Application there too, and calls its onCreate. The app's start (React
 * Native, and Expo's application lifecycle listeners, which start its modules) is skipped there,
 * as Stripe requires, before anything else; then Stripe's SDK learns the app's lifecycle, in the
 * app's own process only. The rest of the app runs from its own components (activities, services
 * such as modules/card-socket's CardSocketService, receivers, providers), which have no
 * `android:process` of their own: Android starts them in the app's process, never in Stripe's.
 * onConfigurationChanged skips Expo's listeners in Stripe's process too: ApplicationLifecycleDispatcher
 * would create them there at the first change of configuration.
 */
const TEMPLATE_IMPORT = "import com.facebook.react.ReactApplication\n";

const STRIPE_IMPORTS =
  "import com.stripeterminalreactnative.TapToPay\n" +
  "import com.stripeterminalreactnative.TerminalApplicationDelegate\n";

/** MainApplication.onCreate, as Expo's template (Expo SDK 58) has it. */
export const TEMPLATE_ON_CREATE =
  "  override fun onCreate() {\n" +
  "    super.onCreate()\n" +
  "    DefaultNewArchitectureEntryPoint.releaseLevel = try {\n" +
  "      ReleaseLevel.valueOf(BuildConfig.REACT_NATIVE_RELEASE_LEVEL.uppercase())\n" +
  "    } catch (e: IllegalArgumentException) {\n" +
  "      ReleaseLevel.STABLE\n" +
  "    }\n" +
  "    loadReactNative(this)\n" +
  "    ApplicationLifecycleDispatcher.onApplicationCreate(this)\n" +
  "  }\n";

/** MainApplication.onConfigurationChanged, as Expo's template (Expo SDK 58) has it. */
export const TEMPLATE_ON_CONFIGURATION_CHANGED =
  "  override fun onConfigurationChanged(newConfig: Configuration) {\n" +
  "    super.onConfigurationChanged(newConfig)\n" +
  "    ApplicationLifecycleDispatcher.onConfigurationChanged(this, newConfig)\n" +
  "  }\n";

const IN_TAP_TO_PAY_PROCESS =
  "    // Stripe's Tap to Pay process (plugins/tap-to-pay): nothing of the app starts there.\n" +
  "    if (TapToPay.isInTapToPayProcess()) return\n";

/** `text` with `from`, found exactly once, replaced by `to`. Throws otherwise, naming `label`. */
function replaceOnce(text: string, from: string, to: string, label: string): string {
  const first = text.indexOf(from);
  if (first === -1 || text.indexOf(from, first + from.length) !== -1) {
    throw new Error(`MainApplication.kt: ${label} is not Expo's template.`);
  }
  return text.slice(0, first) + to + text.slice(first + from.length);
}

/** `kotlin` (MainApplication.kt) with Stripe's Tap to Pay process skipped and its SDK told. */
export function withTapToPayApplication(kotlin: string): string {
  let text = replaceOnce(kotlin, TEMPLATE_IMPORT, TEMPLATE_IMPORT + STRIPE_IMPORTS, "its imports");
  text = replaceOnce(
    text,
    TEMPLATE_ON_CREATE,
    TEMPLATE_ON_CREATE.replace(
      "    super.onCreate()\n",
      "    super.onCreate()\n" +
        IN_TAP_TO_PAY_PROCESS +
        "    TerminalApplicationDelegate.onCreate(this)\n"
    ),
    "onCreate"
  );
  return replaceOnce(
    text,
    TEMPLATE_ON_CONFIGURATION_CHANGED,
    TEMPLATE_ON_CONFIGURATION_CHANGED.replace(
      "    super.onConfigurationChanged(newConfig)\n",
      "    super.onConfigurationChanged(newConfig)\n" + IN_TAP_TO_PAY_PROCESS
    ),
    "onConfigurationChanged"
  );
}

/*
 * Stripe's library declares the precise location up to Android 11 only (`android:maxSdkVersion` 30:
 * from Android 12, Stripe reads the approximate one), and Android's manifest merger gives that
 * attribute to the app's own declaration of it: "Where to pay with your card"'s map
 * (app.config.ts, LOCATION_PERMISSIONS) could no longer ask for the precise location from
 * Android 12. The attribute is removed from the merged manifest.
 */
export const FINE_LOCATION = "android.permission.ACCESS_FINE_LOCATION";

/** `manifest` (AndroidManifest.xml) declaring the precise location on every Android version. */
export function withFineLocationOnEveryVersion(
  manifest: AndroidConfig.Manifest.AndroidManifest
): AndroidConfig.Manifest.AndroidManifest {
  const permissions = manifest.manifest["uses-permission"] ?? [];
  const declared = permissions.filter(
    (permission) => permission.$["android:name"] === FINE_LOCATION
  );
  if (declared.length !== 1) {
    throw new Error(`AndroidManifest.xml: ${FINE_LOCATION} is not declared once (app.config.ts).`);
  }
  if (Object.keys(declared[0].$).some((name) => name !== "android:name")) {
    throw new Error(`AndroidManifest.xml: ${FINE_LOCATION} has other attributes already.`);
  }
  const everyVersion = {
    $: { "android:name": FINE_LOCATION, "tools:remove": "android:maxSdkVersion" }
  };
  return AndroidConfig.Manifest.ensureToolsAvailable({
    ...manifest,
    manifest: {
      ...manifest.manifest,
      $: { ...manifest.manifest.$ },
      "uses-permission": permissions.map((permission) =>
        permission === declared[0] ? everyVersion : permission
      )
    }
  });
}

const withTapToPayAndroid: ConfigPlugin = (config) =>
  withAndroidManifest(
    withMainApplication(config, (config) => {
      if (config.modResults.language !== "kt") {
        throw new Error("MainApplication is not Kotlin, as Expo's template.");
      }
      config.modResults.contents = withTapToPayApplication(config.modResults.contents);
      return config;
    }),
    (config) => {
      config.modResults = withFineLocationOnEveryVersion(config.modResults);
      return config;
    }
  );

const withTapToPayIos: ConfigPlugin = (config) =>
  withEntitlementsPlist(config, (config) => {
    config.modResults = withTapToPayEntitlement(config.modResults);
    return config;
  });

const withTapToPay: ConfigPlugin<TapToPayProps> = (config, props) => {
  if (typeof props?.android !== "boolean" || typeof props.iosEntitlement !== "boolean") {
    throw new Error("plugins/tap-to-pay: `android` and `iosEntitlement` are required.");
  }
  const android = props.android ? withTapToPayAndroid(config) : config;
  return props.iosEntitlement ? withTapToPayIos(android) : android;
};

export default withTapToPay;
