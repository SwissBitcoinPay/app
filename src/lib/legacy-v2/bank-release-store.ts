import * as SecureStore from "expo-secure-store";

import { LEGACY_BANK_RELEASE_KEY } from "./bank-release-format";

/** The stored list of bank-release-format.ts. Same API on the web: bank-release-store.web.ts. */

const OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY
};

export function readBankReleaseText(): Promise<string | null> {
  return SecureStore.getItemAsync(LEGACY_BANK_RELEASE_KEY, OPTIONS);
}

export function writeBankReleaseText(text: string): Promise<void> {
  return SecureStore.setItemAsync(LEGACY_BANK_RELEASE_KEY, text, OPTIONS);
}
