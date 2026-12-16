import { isSinceVersion, parseSeen, type PreviewsKnown } from "./record";

/**
 * Storage base name of this device's copy of the feature previews seen, per profile slot
 * (slotKey, src/lib/profiles/slots.ts). Never rename it: installed apps keep it there. "Log out"
 * wipes it with the device's other keys (device-wipe.ts), and so does the removal of an employee's
 * profile (wipeSlot).
 */
export const FEATURE_PREVIEWS_KEY = "feature-previews";

/** Format of the stored copy. A change of format needs a new version. */
const STATE_FORMAT_VERSION = 1;

/**
 * What the store holds: none (null), what the profile knows, or a copy this app cannot read
 * ("foreign": damaged, of another format, a newer app's), which shows nothing and is never written
 * over.
 */
export type StoredPreviews = PreviewsKnown | "foreign" | null;

export function serializePreviews(known: PreviewsKnown): string {
  return JSON.stringify({ version: STATE_FORMAT_VERSION, since: known.since, seen: known.seen });
}

export function parseStoredPreviews(stored: string | null): StoredPreviews {
  if (stored === null) return null;
  try {
    const value = JSON.parse(stored) as { version?: unknown; since?: unknown; seen?: unknown };
    if (value?.version !== STATE_FORMAT_VERSION) return "foreign";
    if (!(value.since === null || isSinceVersion(value.since))) return "foreign";
    const seen = parseSeen(value.seen);
    return seen ? { since: value.since, seen } : "foreign";
  } catch {
    return "foreign";
  }
}
