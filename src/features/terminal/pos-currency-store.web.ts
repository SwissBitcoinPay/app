import { slotKey } from "@/lib/profiles/slots";

import {
  POS_CURRENCY_STORE_KEY,
  parseStoredPosCurrency,
  serializePosCurrency,
  type PosCurrencyChoice
} from "./pos-currency-format";

/** Same API as pos-currency-store.ts, in this browser's `localStorage`. */

export async function loadPosCurrency(): Promise<PosCurrencyChoice | null> {
  try {
    return parseStoredPosCurrency(localStorage.getItem(slotKey(POS_CURRENCY_STORE_KEY)));
  } catch {
    return null;
  }
}

export async function savePosCurrency(choice: PosCurrencyChoice): Promise<void> {
  localStorage.setItem(slotKey(POS_CURRENCY_STORE_KEY), serializePosCurrency(choice));
}
