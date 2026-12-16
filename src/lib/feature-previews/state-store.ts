import * as SecureStore from "expo-secure-store";

import { slotKey } from "@/lib/profiles/slots";

import type { PreviewsKnown } from "./record";
import {
  FEATURE_PREVIEWS_KEY,
  parseStoredPreviews,
  serializePreviews,
  type StoredPreviews
} from "./state-format";

/**
 * This device's copy of the feature previews seen, for the profile slot in use (or `slot`). Same
 * API on the web: state-store.web.ts.
 */

const OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY
};

/** The stored copy. Rejects when the store cannot be read. */
export async function loadStoredPreviews(slot?: number): Promise<StoredPreviews> {
  return parseStoredPreviews(
    await SecureStore.getItemAsync(slotKey(FEATURE_PREVIEWS_KEY, slot), OPTIONS)
  );
}

export async function saveStoredPreviews(known: PreviewsKnown, slot?: number): Promise<void> {
  await SecureStore.setItemAsync(
    slotKey(FEATURE_PREVIEWS_KEY, slot),
    serializePreviews(known),
    OPTIONS
  );
}
