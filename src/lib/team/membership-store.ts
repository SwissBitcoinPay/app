import * as SecureStore from "expo-secure-store";

import { logFailure } from "@/lib/log/log";
import { slotKey } from "@/lib/profiles/slots";

import { MEMBERSHIP_KEY, parseMembership, type Membership } from "./membership";

/**
 * The device's membership in the secure storage (Keychain on iOS, Keystore-encrypted on Android),
 * like the point of sale's profile: without biometrics, out of the iCloud and Google backups (a
 * restored device is invited again). Same API on the web: membership-store.web.ts.
 */

const OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY
};

/** The membership of `slot` (the active one by default), null when none or unreadable. */
export async function loadMembership(slot?: number): Promise<Membership | null> {
  try {
    const stored = await SecureStore.getItemAsync(slotKey(MEMBERSHIP_KEY, slot), OPTIONS);
    return stored === null ? null : parseMembership(JSON.parse(stored));
  } catch (error) {
    logFailure("Unreadable team membership", error);
    return null;
  }
}

/** Saves `membership` in `slot` (the active one by default). */
export async function saveMembership(membership: Membership, slot?: number): Promise<void> {
  await SecureStore.setItemAsync(
    slotKey(MEMBERSHIP_KEY, slot),
    JSON.stringify(membership),
    OPTIONS
  );
}

export async function clearMembership(): Promise<void> {
  await SecureStore.deleteItemAsync(slotKey(MEMBERSHIP_KEY), OPTIONS);
}
