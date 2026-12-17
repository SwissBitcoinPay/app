import { Linking, PermissionsAndroid, Platform } from "react-native";

import { expectSystemUi, openSystemSettings, withSystemUi } from "@/lib/system-ui";

/*
 * The phone's position, which Stripe requires while it takes card payments (its SDK refuses to
 * connect the reader without it). On Android the app asks for it, when Stripe is linked or before
 * an employee's first card payment, never before. On iPhone, Stripe's SDK asks for it itself, with
 * the app's usage description (app.config.ts, LOCATION_USAGE). Allowed, the position also needs
 * the phone's location switched on: Stripe's SDK tells it off (LOCATION_SERVICES_DISABLED), which
 * openLocationSettings fixes.
 */

export type LocationAccess = "granted" | "denied" | "blocked";

/** Whether the app may read the position, without asking. */
export async function locationAccess(): Promise<LocationAccess> {
  if (Platform.OS !== "android") return "granted";
  const granted = await PermissionsAndroid.check(
    PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION
  ).catch(() => false);
  return granted ? "granted" : "denied";
}

/**
 * Asks for the position when not granted yet: "blocked" once the user refused it for good (only
 * the system's settings give it back then).
 */
export async function askLocation(): Promise<LocationAccess> {
  if (Platform.OS !== "android") return "granted";
  if ((await locationAccess()) === "granted") return "granted";
  // The system's dialog over the app: not the app left (its lock, src/lib/system-ui.ts).
  const result = await withSystemUi(() =>
    PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION)
  ).catch(() => PermissionsAndroid.RESULTS.DENIED);
  if (result === PermissionsAndroid.RESULTS.GRANTED) return "granted";
  return result === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN ? "blocked" : "denied";
}

/**
 * Where the phone's location is turned on: Android's location settings
 * (`Settings.ACTION_LOCATION_SOURCE_SETTINGS`), else the app's own settings (iPhone, where the
 * position is allowed app by app; an Android where no activity answers that action).
 */
export async function openLocationSettings(): Promise<void> {
  if (Platform.OS === "android") {
    // The holder comes back from them: not leaving the app (src/lib/system-ui.ts).
    expectSystemUi();
    try {
      await Linking.sendIntent("android.settings.LOCATION_SOURCE_SETTINGS");
      return;
    } catch {
      // React Native rejects when no activity resolves the action: the app's settings then.
    }
  }
  await openSystemSettings();
}
