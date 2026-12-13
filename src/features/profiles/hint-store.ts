import * as SecureStore from "expo-secure-store";

import {
  parseStoredHint,
  PROFILES_HINT_KEY,
  serializeHint,
  type HintState,
  type StoredHint
} from "./hint-format";

/** The hint "Your cards are here" of this device (hint.ts). Same API on the web: hint-store.web.ts. */

const OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY
};

/** The stored record. Rejects when the store cannot be read. */
export async function loadHint(): Promise<StoredHint> {
  return parseStoredHint(await SecureStore.getItemAsync(PROFILES_HINT_KEY, OPTIONS));
}

export async function saveHint(state: HintState): Promise<void> {
  await SecureStore.setItemAsync(PROFILES_HINT_KEY, serializeHint(state), OPTIONS);
}
