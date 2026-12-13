import { slotKey } from "@/lib/profiles/slots";

import { MEMBERSHIP_KEY, parseMembership, type Membership } from "./membership";

/**
 * Same API as membership-store.ts, in the browser's `localStorage` (the web has no secure
 * storage), like the point of sale's profile. In this browser only, gone with the site data:
 * Safari clears it after 7 days without a visit, except for a web app added to the home screen.
 */

/** The membership of `slot` (the active one by default), null when none or unreadable. */
export async function loadMembership(slot?: number): Promise<Membership | null> {
  try {
    const stored = localStorage.getItem(slotKey(MEMBERSHIP_KEY, slot));
    return stored === null ? null : parseMembership(JSON.parse(stored));
  } catch {
    return null;
  }
}

export async function saveMembership(membership: Membership, slot?: number): Promise<void> {
  localStorage.setItem(slotKey(MEMBERSHIP_KEY, slot), JSON.stringify(membership));
}

export async function clearMembership(): Promise<void> {
  localStorage.removeItem(slotKey(MEMBERSHIP_KEY));
}
