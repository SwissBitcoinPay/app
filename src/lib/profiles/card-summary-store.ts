import * as SecureStore from "expo-secure-store";

import { logFailure } from "@/lib/log/log";

import {
  PROFILE_CARDS_KEY,
  parseProfileCards,
  profileCardsValue,
  type ProfileCards
} from "./card-summary";

/**
 * The cards' summary (card-summary.ts) in the secure storage, beside the point of sale's profile:
 * without biometrics, out of the backups. Same API on the web: card-summary-store.web.ts.
 */

const OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY
};

export async function loadProfileCards(): Promise<ProfileCards | null> {
  try {
    const stored = await SecureStore.getItemAsync(PROFILE_CARDS_KEY, OPTIONS);
    return stored === null ? null : parseProfileCards(JSON.parse(stored));
  } catch (error) {
    logFailure("Unreadable summary of the cards", error);
    return null;
  }
}

export async function saveProfileCards(summary: ProfileCards): Promise<void> {
  await SecureStore.setItemAsync(
    PROFILE_CARDS_KEY,
    JSON.stringify(profileCardsValue(summary)),
    OPTIONS
  );
}

export async function clearProfileCards(): Promise<void> {
  await SecureStore.deleteItemAsync(PROFILE_CARDS_KEY, OPTIONS);
}
