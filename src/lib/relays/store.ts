import { deleteCardItem, getCardItem, setCardItem } from "@/lib/card/card-keychain";
import { logFailure } from "@/lib/log/log";
import { slotKey } from "@/lib/profiles/slots";

import { RELAYS_KEY, parseStoredRelays, storedRelays } from "./stored";

/**
 * The device's relays in the secure storage, like the point of sale's profile (without
 * biometrics, out of the iCloud and Google backups: a restored device starts from the default
 * list, and gets the account's at the next login). With the card items (card-keychain.ts): the
 * iOS notification service extension reads them, to read a card's own copies on them. Same API on
 * the web: store.web.ts. One list per profile slot (src/lib/profiles/slots.ts): the account's
 * relays, or a team's.
 */

/** The list of `slot` (the active one by default), null when none or unreadable. */
export async function loadStoredRelays(slot?: number): Promise<string[] | null> {
  try {
    const stored = await getCardItem(slotKey(RELAYS_KEY, slot));
    return stored === null ? null : parseStoredRelays(JSON.parse(stored));
  } catch (error) {
    logFailure("Unreadable relays of the device", error);
    return null;
  }
}

/** Saves `relays` as the list of `slot` (the active one by default). */
export async function saveStoredRelays(relays: readonly string[], slot?: number): Promise<void> {
  await setCardItem(slotKey(RELAYS_KEY, slot), JSON.stringify(storedRelays(relays)));
}

export async function clearStoredRelays(): Promise<void> {
  await deleteCardItem(slotKey(RELAYS_KEY));
}
