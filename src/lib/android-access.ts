import { Linking, PermissionsAndroid, type Permission } from "react-native";

import { expectSystemUi, openSystemSettings, withSystemUi } from "@/lib/system-ui";

/*
 * What Android lets the app use once the user allowed it. Android only: each caller tells what
 * stands for it elsewhere.
 */

export type Access = "granted" | "denied" | "blocked";

/** Whether the app has `permission`, without asking. */
export async function accessTo(permission: Permission): Promise<Access> {
  const granted = await PermissionsAndroid.check(permission).catch(() => false);
  return granted ? "granted" : "denied";
}

/**
 * Asks for `permission` when not granted yet: "blocked" once the user refused it for good (only the
 * system's settings give it back then).
 */
export async function askAccess(permission: Permission): Promise<Access> {
  if ((await accessTo(permission)) === "granted") return "granted";
  // The system's dialog over the app: not the app left (its lock, src/lib/system-ui.ts).
  const result = await withSystemUi(() => PermissionsAndroid.request(permission)).catch(
    () => PermissionsAndroid.RESULTS.DENIED
  );
  if (result === PermissionsAndroid.RESULTS.GRANTED) return "granted";
  return result === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN ? "blocked" : "denied";
}

/** Opens the screen of Android's settings that answers `action`, else the app's own settings. */
export async function openAndroidSettings(action: string): Promise<void> {
  // The holder comes back from them: not leaving the app (src/lib/system-ui.ts).
  expectSystemUi();
  try {
    await Linking.sendIntent(action);
  } catch {
    // React Native rejects when no activity resolves the action: the app's settings then.
    await openSystemSettings();
  }
}
