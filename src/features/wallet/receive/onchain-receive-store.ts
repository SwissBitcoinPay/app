import * as SecureStore from "expo-secure-store";

import { RECEIVE_ONCHAIN_KEY } from "./onchain-receive-format";

/**
 * "Receive"'s bitcoin address and the payments seen to it (onchain-receive.ts), as stored on this
 * device. Same API on the web: onchain-receive-store.web.ts.
 */

const OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY
};

/** The stored record as written (onchain-receive-format.ts), null when none. Rejects on a failure. */
export async function loadReceiveOnchain(): Promise<string | null> {
  return SecureStore.getItemAsync(RECEIVE_ONCHAIN_KEY, OPTIONS);
}

export async function saveReceiveOnchain(serialized: string): Promise<void> {
  await SecureStore.setItemAsync(RECEIVE_ONCHAIN_KEY, serialized, OPTIONS);
}
