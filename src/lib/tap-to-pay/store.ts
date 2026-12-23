import * as SecureStore from "expo-secure-store";

import { slotKey } from "@/lib/profiles/slots";

import {
  BANK_CARD_PENDING_KEY,
  BANK_CARD_RECORD_KEY,
  BANK_CARD_REFUSAL_KEY,
  BANK_CARD_REFUSAL_VERSION,
  parseBankCardRecord,
  parseBankCardRefusal,
  parsePendingBankCardPayment,
  type BankCardRecord,
  type BankCardRefusalRecord,
  type DeviceRefusal,
  type PendingBankCardPayment
} from "./store-format";

/*
 * The device's Stripe link and its payment pending (store-format.ts), in the secure storage of the
 * active profile slot, as the point of sale's profile (src/lib/terminal/profile.ts): readable in
 * till mode, left out of the backups; and Stripe's refusal of the phone, the same for every slot.
 * Same API on the web: store.web.ts.
 */

const OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY
};

export async function loadBankCardRecord(): Promise<BankCardRecord | null> {
  try {
    const stored = await SecureStore.getItemAsync(slotKey(BANK_CARD_RECORD_KEY), OPTIONS);
    return stored === null ? null : parseBankCardRecord(JSON.parse(stored));
  } catch {
    return null;
  }
}

export async function saveBankCardRecord(record: BankCardRecord): Promise<void> {
  await SecureStore.setItemAsync(slotKey(BANK_CARD_RECORD_KEY), JSON.stringify(record), OPTIONS);
}

export async function loadPendingBankCardPayment(): Promise<PendingBankCardPayment | null> {
  try {
    const stored = await SecureStore.getItemAsync(slotKey(BANK_CARD_PENDING_KEY), OPTIONS);
    return stored === null ? null : parsePendingBankCardPayment(JSON.parse(stored));
  } catch {
    return null;
  }
}

export async function savePendingBankCardPayment(pending: PendingBankCardPayment): Promise<void> {
  await SecureStore.setItemAsync(slotKey(BANK_CARD_PENDING_KEY), JSON.stringify(pending), OPTIONS);
}

/** Forgets the payment pending: any, or only the one of the sale of `saleKey` (hex). */
export async function clearPendingBankCardPayment(saleKey?: string): Promise<void> {
  if (saleKey !== undefined && (await loadPendingBankCardPayment())?.saleKey !== saleKey) return;
  await SecureStore.deleteItemAsync(slotKey(BANK_CARD_PENDING_KEY), OPTIONS);
}

/** Stripe's refusal of this phone; null without one, or unreadable. */
export async function loadBankCardRefusal(): Promise<DeviceRefusal | null> {
  try {
    const stored = await SecureStore.getItemAsync(BANK_CARD_REFUSAL_KEY, OPTIONS);
    return stored === null ? null : (parseBankCardRefusal(JSON.parse(stored))?.reason ?? null);
  } catch {
    return null;
  }
}

export async function saveBankCardRefusal(reason: DeviceRefusal): Promise<void> {
  const record: BankCardRefusalRecord = { version: BANK_CARD_REFUSAL_VERSION, reason };
  await SecureStore.setItemAsync(BANK_CARD_REFUSAL_KEY, JSON.stringify(record), OPTIONS);
}

export async function clearBankCardRefusal(): Promise<void> {
  await SecureStore.deleteItemAsync(BANK_CARD_REFUSAL_KEY, OPTIONS);
}
