import { deleteCardItem, getCardItem, setCardItem } from "@/lib/card/card-keychain";

import { DEVICE_PROFILES_KEY, parseDeviceProfiles, type DeviceProfiles } from "./registry-format";

/**
 * The device's profiles (registry-format.ts) with the card items (card-keychain.ts): the iOS
 * notification service extension reads which slot is the account's, to read its relays. Same API
 * on the web: registry-store.web.ts.
 */

/** The stored record: null when none, "unreadable" when one is there but cannot be read. */
export async function loadStoredProfiles(): Promise<
  DeviceProfiles | "newer" | "unreadable" | null
> {
  const stored = await getCardItem(DEVICE_PROFILES_KEY);
  if (stored === null) return null;
  try {
    return parseDeviceProfiles(JSON.parse(stored)) ?? "unreadable";
  } catch {
    return "unreadable";
  }
}

export async function saveStoredProfiles(profiles: DeviceProfiles): Promise<void> {
  await setCardItem(DEVICE_PROFILES_KEY, JSON.stringify(profiles));
}

export async function clearStoredProfiles(): Promise<void> {
  await deleteCardItem(DEVICE_PROFILES_KEY);
}
