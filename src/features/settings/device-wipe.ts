import { Directory, Paths } from "expo-file-system";
import * as SecureStore from "expo-secure-store";

import { COUNTRY_DETECTION_KEY } from "@/features/account/country-detection-format";
import { READ_DEPOSITS_DIR_NAME } from "@/features/activity/read-deposits-store";
import { THEME_KEY } from "@/features/appearance/theme-format";
import { ASSISTANT_ALERTS_KEY } from "@/features/invoices/alert-dismissals-format";
import { resetThemePreference } from "@/features/appearance/theme-preference";
import { DOCK_STORE_KEY } from "@/features/navigation/dock-format";
import { NOTIFICATIONS_OFFER_KEY } from "@/features/notification-offer/offer-format";
import { resetAppLock } from "@/features/app-lock/preference";
import { APP_LOCK_KEY } from "@/features/app-lock/preference-format";
import { POS_CURRENCY_STORE_KEY } from "@/features/terminal/pos-currency-format";
import { POS_MODE_STORE_KEY } from "@/features/terminal/pos-mode-format";
import { DISCREET_STORE_KEY } from "@/features/wallet/discreet-format";
import { RECEIVE_ONCHAIN_KEY } from "@/features/wallet/receive/onchain-receive-format";
import { CARD_WALLETS_NAME } from "@/lib/breez/card-wallet-names";
import { APP_FRONT_DIR_NAME } from "@/lib/card/app-front";
import { EXTENSION_DIR_NAME, forgetSharedCardDirectories } from "@/lib/card/card-files";
import { deleteCardItem } from "@/lib/card/card-keychain";
import { CARD_PASSES_KEY } from "@/lib/card/card-pass-store";
import { forgetCardSocket } from "@/lib/card/card-socket";
import { CARD_STATES_KEY } from "@/lib/card/card-store";
import { CARD_PAYEES_DIR_NAME } from "@/lib/card/payees";
import { CARD_DEVICE_KEY, forgetDeviceKey } from "@/lib/card/device-key";
import { CARD_PAYMENTS_DIR_NAME } from "@/lib/card/payment-log";
import { CARD_PAY_RECEIVERS_KEY } from "@/lib/card/pay-receivers";
import { forgetProbe } from "@/lib/card/probe-store";
import { CARD_PUSH_MARKS_KEY } from "@/lib/card/push-marks";
import { CARD_WAKES_DIR_NAME } from "@/lib/card/wake-journal";
import { FEATURE_PREVIEWS_KEY } from "@/lib/feature-previews/state-format";
import { LEGACY_BANK_RELEASE_KEY } from "@/lib/legacy-v2/bank-release-format";
import { LEGACY_FREEZE_OWED_KEY } from "@/lib/legacy-v2/freeze-owed-format";
import { LEGACY_HISTORY_OWED_KEY } from "@/lib/legacy-v2/history-owed-format";
import { LEGACY_WALLET_OWNER_KEY } from "@/lib/legacy-v2/wallet-owner-format";
import { LEGACY_WATCH_KEY } from "@/lib/legacy-v2/watch-format";
import { clearLog } from "@/lib/log/log";
import { dropOrdersBooks } from "@/lib/mtpelerin/orders-book";
import { MTP_ORDERS_DIR_NAME } from "@/lib/mtpelerin/orders-store";
import { MTPELERIN_SESSION_KEY } from "@/lib/mtpelerin/session-format";
import { OBSERVE_CHOICE_KEY } from "@/lib/observe/choice-format";
import { resetObserveChoice } from "@/lib/observe/observe";
import { clearPendingLinks } from "@/lib/payment-link/pending";
import { PROFILES_HINT_KEY } from "@/features/profiles/hint-format";
import { resetPrinterSetting } from "@/features/receipt/printer";
import { PRINTER_KEY } from "@/features/receipt/printer-format";
import { resetDeviceRefusal } from "@/features/tap-to-pay/device-refusal";
import { forgetAccountSales } from "@/features/terminal/sale-follow";
import { PROFILE_CARDS_KEY } from "@/lib/profiles/card-summary";
import { UNKNOWN_SLOTS } from "@/lib/profiles/registry-format";
import { clearDeviceProfiles, deviceProfiles } from "@/lib/profiles/registry";
import { loadStoredProfiles } from "@/lib/profiles/registry-store";
import { slotKey } from "@/lib/profiles/slots";
import { MOVES_DIR_NAME } from "@/lib/registry/moves-store";
import { TAP_TO_PAY_EDUCATION_KEY } from "@/lib/tap-to-pay/education";
import {
  BANK_CARD_PENDING_KEY,
  BANK_CARD_RECORD_KEY,
  BANK_CARD_REFUSAL_KEY
} from "@/lib/tap-to-pay/store-format";
import { FOLLOWED_SALES_DIR_NAME } from "@/lib/terminal/followed-sales-store";
import { RELAYS_KEY } from "@/lib/relays/stored";
import { MEMBER_LOT_KEY } from "@/lib/team/member-lot";
import { MEMBERSHIP_KEY } from "@/lib/team/membership";
import { loadMembership } from "@/lib/team/membership-store";
import { OWNER_DEVICE_KEY } from "@/lib/team/owner-device";
import { cancelRecoveryReminders } from "@/features/recovery-check/reminders";
import { RESCUE_TRACES_KEY } from "@/features/rescue/traces";
import {
  BRANDING_RECORD_KEY,
  CATALOG_RECORD_KEY,
  ONCHAIN_POOL_KEY,
  PASSKEY_RECORD_KEY,
  REGISTRY_RECORD_KEY,
  TERMINAL_OPTIONS_KEY,
  TERMINAL_PROFILE_KEY
} from "@/lib/terminal/model";

import { resetAmountUnit } from "./amount-unit";
import { AMOUNT_UNIT_KEY } from "./amount-unit-format";
import { clearAppCache } from "./cache-wipe";

/*
 * "Log out" of the owner: everything the app keeps on this device
 * goes. Its secure storage has no list of its keys: each one is named here (a new key of the app
 * belongs here too). Then the files of the documents directory: the merchant settings and the
 * Breez SDK's storage, the account's wallet's and the card wallets', which its wallet's passkey
 * restores at the next login. Same API on the web: device-wipe.web.ts. The wallets must be
 * disconnected first (src/lib/breez/connection.ts): one SDK instance never shares its storage, nor
 * finds it gone under it.
 *
 * The one key of the app that stays: the release notes opened (RELEASE_NOTES_SEEN_KEY,
 * src/features/release-notes/seen-format.ts), so that "What's new" opens by itself once per
 * device, never again after a "Log out". It names no account and holds nothing of one.
 *
 * The v2 app's keychain is not the app's storage (src/lib/legacy-v2/store.ts): its wallet's words,
 * if still here (their transfer not settled), stay, but the account they went to is forgotten
 * (LEGACY_WALLET_OWNER_KEY): no account opened next on this device may take their money
 * (src/features/migration/wallet-owner.ts), only their owner who types them.
 */

const OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY
};

/** The secure storage's keys of the app, the pending payment links' apart (pending.ts). */
const SECURE_KEYS = [
  TERMINAL_PROFILE_KEY,
  ONCHAIN_POOL_KEY,
  REGISTRY_RECORD_KEY,
  TERMINAL_OPTIONS_KEY,
  BRANDING_RECORD_KEY,
  CATALOG_RECORD_KEY,
  PASSKEY_RECORD_KEY,
  DOCK_STORE_KEY,
  APP_LOCK_KEY,
  DISCREET_STORE_KEY,
  RECEIVE_ONCHAIN_KEY,
  AMOUNT_UNIT_KEY,
  PRINTER_KEY,
  THEME_KEY,
  COUNTRY_DETECTION_KEY,
  POS_MODE_STORE_KEY,
  POS_CURRENCY_STORE_KEY,
  RELAYS_KEY,
  MEMBERSHIP_KEY,
  MEMBER_LOT_KEY,
  OWNER_DEVICE_KEY,
  CARD_DEVICE_KEY,
  CARD_STATES_KEY,
  CARD_PUSH_MARKS_KEY,
  CARD_PASSES_KEY,
  CARD_PAY_RECEIVERS_KEY,
  OBSERVE_CHOICE_KEY,
  NOTIFICATIONS_OFFER_KEY,
  RESCUE_TRACES_KEY,
  MTPELERIN_SESSION_KEY,
  LEGACY_WATCH_KEY,
  LEGACY_HISTORY_OWED_KEY,
  LEGACY_FREEZE_OWED_KEY,
  LEGACY_BANK_RELEASE_KEY,
  LEGACY_WALLET_OWNER_KEY,
  ASSISTANT_ALERTS_KEY,
  PROFILE_CARDS_KEY,
  PROFILES_HINT_KEY,
  FEATURE_PREVIEWS_KEY,
  BANK_CARD_RECORD_KEY,
  BANK_CARD_PENDING_KEY,
  BANK_CARD_REFUSAL_KEY,
  TAP_TO_PAY_EDUCATION_KEY
] as const;

/**
 * The keys of SECURE_KEYS kept per profile slot (src/lib/profiles/slots.ts): slot 0's are those
 * above, slot n's `<key>.<n>`.
 */
const SLOT_KEYS = [
  TERMINAL_PROFILE_KEY,
  REGISTRY_RECORD_KEY,
  TERMINAL_OPTIONS_KEY,
  BRANDING_RECORD_KEY,
  CATALOG_RECORD_KEY,
  POS_MODE_STORE_KEY,
  POS_CURRENCY_STORE_KEY,
  MEMBERSHIP_KEY,
  MEMBER_LOT_KEY,
  FEATURE_PREVIEWS_KEY,
  BANK_CARD_RECORD_KEY,
  BANK_CARD_PENDING_KEY
] as const;

/** The keys of SECURE_KEYS shared with the iOS extension where the build has it (card-keychain.ts). */
const SHARED_CARD_KEYS = [
  CARD_DEVICE_KEY,
  CARD_STATES_KEY,
  CARD_PASSES_KEY,
  CARD_PAY_RECEIVERS_KEY,
  RELAYS_KEY
] as const;

/** The shared card keys kept per profile slot (as SLOT_KEYS). */
const SLOT_CARD_KEYS = [RELAYS_KEY] as const;

/** The slots past slot 0 the device may have used: 1 to its next slot's number, excluded. */
async function usedSlots(): Promise<number[]> {
  let next = deviceProfiles()?.nextSlot ?? 0;
  try {
    const stored = await loadStoredProfiles();
    if (stored === "unreadable" || stored === "newer") next = Math.max(next, UNKNOWN_SLOTS);
    else if (stored) next = Math.max(next, stored.nextSlot);
  } catch {
    next = Math.max(next, UNKNOWN_SLOTS);
  }
  return Array.from({ length: Math.max(0, next - 1) }, (_, index) => index + 1);
}

/**
 * The directories of DIRECTORIES in the app group's container there (card-files.ts), and the
 * extension's own.
 */
const SHARED_CARD_DIRECTORIES = [
  CARD_PAYMENTS_DIR_NAME,
  CARD_PAYEES_DIR_NAME,
  EXTENSION_DIR_NAME,
  APP_FRONT_DIR_NAME
] as const;

/** Directories of the documents directory the app writes: never rename them (their modules). */
const DIRECTORIES = [
  "merchant-settings",
  "breez-sdk-spark",
  CARD_WALLETS_NAME,
  MOVES_DIR_NAME,
  READ_DEPOSITS_DIR_NAME,
  FOLLOWED_SALES_DIR_NAME,
  MTP_ORDERS_DIR_NAME,
  CARD_PAYMENTS_DIR_NAME,
  CARD_PAYEES_DIR_NAME,
  CARD_WAKES_DIR_NAME
] as const;

/** Removes everything the app keeps on this device. Rejects when something could not be removed. */
export async function wipeDevice(): Promise<void> {
  // Read first: the device's profiles, which name the other slots, go with the card items.
  const slots = await usedSlots();
  const failures: unknown[] = [];
  const attempt = async (remove: () => unknown) => {
    try {
      await remove();
    } catch (error) {
      failures.push(error);
    }
  };
  await attempt(() => clearPendingLinks());
  // The phone's notifications of the check of the 12 words (recovery-check/reminders.ts).
  await attempt(() => cancelRecoveryReminders());
  // The card payments' device key, in memory too: a next account gets a new one.
  forgetDeviceKey();
  // The Mt Pelerin orders in memory: none is written again once their directory is gone.
  dropOrdersBooks();
  // "Ask for biometrics…" as read: a next account starts from its own default.
  resetAppLock();
  // "Send crash reports" too, applied at once (src/lib/observe/).
  resetObserveChoice();
  // The app's journal and its copy for support (src/lib/log/), and what this session keeps of it.
  await attempt(() => clearLog());
  // The exports and PDFs left in the cache, which name the business's clients (cache-wipe.ts).
  await attempt(() => clearAppCache());
  for (const key of SECURE_KEYS) await attempt(() => SecureStore.deleteItemAsync(key, OPTIONS));
  // "Currency shown first" read again once its key is gone: the default (settings/amount-unit.ts).
  resetAmountUnit();
  // "Printing" too: no printer chosen (src/features/receipt/printer.ts).
  resetPrinterSetting();
  // "Theme" too: the device's own theme again, at once (src/features/appearance/).
  resetThemePreference();
  // Stripe's refusal of this phone too: proven again by the next account's reader.
  resetDeviceRefusal();
  for (const name of DIRECTORIES) {
    await attempt(() => {
      const directory = new Directory(Paths.document, name);
      if (directory.exists) directory.delete();
    });
  }
  // The card items and files shared with the iOS notification service extension (card-keychain.ts,
  // card-files.ts), in the app group's keychain group and container: the extension's own files
  // with them.
  for (const key of SHARED_CARD_KEYS) await attempt(() => deleteCardItem(key));
  // The other profile slots' keys (src/lib/profiles/slots.ts).
  for (const slot of slots) {
    for (const key of SLOT_KEYS) {
      await attempt(() => SecureStore.deleteItemAsync(slotKey(key, slot), OPTIONS));
    }
    for (const key of SLOT_CARD_KEYS) await attempt(() => deleteCardItem(slotKey(key, slot)));
  }
  await attempt(() => forgetSharedCardDirectories(SHARED_CARD_DIRECTORIES));
  // The iOS notification service extension's test (staging, iPhone): its own keychain group and
  // container, outside the documents directory.
  await attempt(() => forgetProbe());
  // The card socket (Android): its service stopped, its listening tokens and its Keystore key gone,
  // outside the documents directory (modules/card-socket).
  await attempt(() => forgetCardSocket());
  if (failures.length > 0) {
    // The device's profiles stay: they name the slots a next wipe removes.
    throw new Error(`The device could not be wiped: ${failures.map(String).join("; ")}`);
  }
  // Last, a card item too (registry-store.ts), in memory with it (registry.ts).
  await clearDeviceProfiles();
}

/**
 * Removes what the device keeps for the employee's profile of `slot` (src/lib/profiles/slots.ts):
 * its slot's keys (SLOT_KEYS, its relays), and the sales it follows for their verdict. Its pending
 * payment links stay: they carry their relays, and any profile finishes them (finalize.ts). Never
 * the account's slot: its data is the device's (wipeDevice). Rejects when something could not be
 * removed (removeSlot tries again at the next launch).
 */
export async function wipeSlot(slot: number): Promise<void> {
  const failures: unknown[] = [];
  const attempt = async (remove: () => unknown) => {
    try {
      await remove();
    } catch (error) {
      failures.push(error);
    }
  };
  const membership = await loadMembership(slot);
  if (membership) await attempt(() => forgetAccountSales(membership.team.toLowerCase()));
  for (const key of SLOT_KEYS) {
    await attempt(() => SecureStore.deleteItemAsync(slotKey(key, slot), OPTIONS));
  }
  for (const key of SLOT_CARD_KEYS) await attempt(() => deleteCardItem(slotKey(key, slot)));
  if (failures.length > 0) {
    throw new Error(`The profile could not be wiped: ${failures.map(String).join("; ")}`);
  }
}
