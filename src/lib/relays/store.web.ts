import { slotKey } from "@/lib/profiles/slots";

import { RELAYS_KEY, parseStoredRelays, storedRelays } from "./stored";

/**
 * Same API as store.ts, in the browser's `localStorage`, like the point of sale's profile. In
 * this browser only, gone with the site data: the default list applies again until the next login.
 */

export async function loadStoredRelays(slot?: number): Promise<string[] | null> {
  try {
    const stored = localStorage.getItem(slotKey(RELAYS_KEY, slot));
    return stored === null ? null : parseStoredRelays(JSON.parse(stored));
  } catch {
    return null;
  }
}

export async function saveStoredRelays(relays: readonly string[], slot?: number): Promise<void> {
  localStorage.setItem(slotKey(RELAYS_KEY, slot), JSON.stringify(storedRelays(relays)));
}

export async function clearStoredRelays(): Promise<void> {
  localStorage.removeItem(slotKey(RELAYS_KEY));
}
