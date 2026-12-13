import * as SecureStore from "expo-secure-store";

import { slotKey } from "@/lib/profiles/slots";

import {
  POS_CURRENCY_STORE_KEY,
  parseStoredPosCurrency,
  serializePosCurrency,
  type PosCurrencyChoice
} from "./pos-currency-format";

/**
 * The point of sale's currency on this device (pos-currency-format.ts), next to its mode
 * (pos-mode-store.ts). Same API on the web: pos-currency-store.web.ts.
 */

const OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY
};

/** The stored choice, null when none (or unreadable): the reference currency then. */
export async function loadPosCurrency(): Promise<PosCurrencyChoice | null> {
  try {
    return parseStoredPosCurrency(
      await SecureStore.getItemAsync(slotKey(POS_CURRENCY_STORE_KEY), OPTIONS)
    );
  } catch {
    return null;
  }
}

export async function savePosCurrency(choice: PosCurrencyChoice): Promise<void> {
  await SecureStore.setItemAsync(
    slotKey(POS_CURRENCY_STORE_KEY),
    serializePosCurrency(choice),
    OPTIONS
  );
}
