import type { BankCardRecord, DeviceRefusal, PendingBankCardPayment } from "./store-format";

/*
 * Same API as store.ts: the web app takes no bank card (Stripe's Tap to Pay runs on phones only),
 * so it keeps no device copy of the Stripe link, no pending payment, nor any refusal of the phone.
 * The account's settings, which hold the link and its restricted key (MerchantSettings.bankCard),
 * are kept as every setting of the account is, in this browser's `localStorage`
 * (src/lib/settings/store.web.ts).
 */

export function loadBankCardRecord(): Promise<BankCardRecord | null> {
  return Promise.resolve(null);
}

export function saveBankCardRecord(_record: BankCardRecord): Promise<void> {
  return Promise.resolve();
}

export function loadPendingBankCardPayment(): Promise<PendingBankCardPayment | null> {
  return Promise.resolve(null);
}

export function savePendingBankCardPayment(_pending: PendingBankCardPayment): Promise<void> {
  return Promise.resolve();
}

export function clearPendingBankCardPayment(_saleKey?: string): Promise<void> {
  return Promise.resolve();
}

export function loadBankCardRefusal(): Promise<DeviceRefusal | null> {
  return Promise.resolve(null);
}

export function saveBankCardRefusal(_reason: DeviceRefusal): Promise<void> {
  return Promise.resolve();
}

export function clearBankCardRefusal(): Promise<void> {
  return Promise.resolve();
}
