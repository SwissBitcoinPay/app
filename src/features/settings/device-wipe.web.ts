import { resetThemePreference } from "@/features/appearance/theme-preference";
import { resetPrinterSetting } from "@/features/receipt/printer";
import { RELEASE_NOTES_SEEN_KEY } from "@/features/release-notes/seen-format";
import { POS_CURRENCY_STORE_KEY } from "@/features/terminal/pos-currency-format";
import { POS_MODE_STORE_KEY } from "@/features/terminal/pos-mode-format";
import { forgetAccountSales } from "@/features/terminal/sale-follow";
import { CARD_WALLETS_NAME } from "@/lib/breez/card-wallet-names";
import { FEATURE_PREVIEWS_KEY } from "@/lib/feature-previews/state-format";
import { clearLog } from "@/lib/log/log";
import { dropOrdersBooks } from "@/lib/mtpelerin/orders-book";
import { forgetMtpSession } from "@/lib/mtpelerin/session-store";
import { clearDeviceProfiles } from "@/lib/profiles/registry";
import { slotKey } from "@/lib/profiles/slots";
import { RELAYS_KEY } from "@/lib/relays/stored";
import { MEMBER_LOT_KEY } from "@/lib/team/member-lot";
import { MEMBERSHIP_KEY } from "@/lib/team/membership";
import { loadMembership } from "@/lib/team/membership-store";
import {
  BRANDING_RECORD_KEY,
  CATALOG_RECORD_KEY,
  REGISTRY_RECORD_KEY,
  TERMINAL_OPTIONS_KEY,
  TERMINAL_PROFILE_KEY
} from "@/lib/terminal/model";

import { resetAmountUnit } from "./amount-unit";

/*
 * Same API as device-wipe.ts, in the browser: the app's origin keeps its data in `localStorage`
 * (every entry of the app) and the Breez SDK's in IndexedDB (`breez-sdk-spark/<network>/<id>` and
 * `…-tree`, src/lib/breez/wallet.web.ts; the card wallets' below `breez-sdk-spark-cards/`), which
 * the wallet's passkey restores at the next login.
 */

/** Prefixes of the Breez SDK's IndexedDB databases (wallet.web.ts). Never rename them. */
const BREEZ_DATABASES = ["breez-sdk-spark", CARD_WALLETS_NAME];

function deleteDatabase(name: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error ?? new Error(`${name}: not deleted`));
    // Another tab holds it open: deleted once it closes it.
    request.onblocked = () => resolve();
  });
}

/** Removes everything the app keeps in this browser. Rejects when something could not be removed. */
export async function wipeDevice(): Promise<void> {
  // The app's journal of this page (src/lib/log/), and its Mt Pelerin session
  // (src/lib/mtpelerin/session-store.web.ts): in memory only. Its orders too, before their entry
  // goes: none is written again (orders-book.ts).
  clearLog();
  dropOrdersBooks();
  await forgetMtpSession();
  // The release notes opened stay, the one exception (device-wipe.ts): "What's new" opens by
  // itself once per device, never again after a "Log out".
  const seen = localStorage.getItem(RELEASE_NOTES_SEEN_KEY);
  localStorage.clear();
  if (seen !== null) localStorage.setItem(RELEASE_NOTES_SEEN_KEY, seen);
  // The device's profiles went with it: in memory too (registry.ts).
  await clearDeviceProfiles();
  // "Currency shown first" read again once its entry is gone: the default (amount-unit.ts).
  resetAmountUnit();
  // "Printing" too: no printer chosen (src/features/receipt/printer.ts).
  resetPrinterSetting();
  // "Theme" too: the device's own theme again, at once (src/features/appearance/).
  resetThemePreference();
  if (typeof indexedDB === "undefined" || typeof indexedDB.databases !== "function") return;
  const databases = await indexedDB.databases();
  await Promise.all(
    databases
      .map(({ name }) => name)
      .filter(
        (name): name is string =>
          !!name && BREEZ_DATABASES.some((prefix) => name.startsWith(prefix))
      )
      .map(deleteDatabase)
  );
}

/** The entries kept per profile slot (src/lib/profiles/slots.ts), as device-wipe.ts' SLOT_KEYS. */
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
  RELAYS_KEY,
  FEATURE_PREVIEWS_KEY
] as const;

/** Same as device-wipe.ts' wipeSlot, in this browser's `localStorage`. */
export async function wipeSlot(slot: number): Promise<void> {
  const membership = await loadMembership(slot);
  if (membership) await forgetAccountSales(membership.team.toLowerCase());
  for (const key of SLOT_KEYS) localStorage.removeItem(slotKey(key, slot));
}
