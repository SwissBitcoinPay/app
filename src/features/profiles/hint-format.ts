/**
 * Storage key of the hint "Your cards are here" (hint.ts), on the device only. Never rename it:
 * installed apps keep it there. "Log out" wipes it with the device's other keys (device-wipe.ts).
 */
export const PROFILES_HINT_KEY = "profiles-hint";

/** Format of the stored record. A change of format needs a new version. */
const HINT_FORMAT_VERSION = 1;

/**
 * Where the hint stands on this device: its bubble shown once ("shown": its dot stays until the
 * profiles' list opens), or over for good ("done").
 */
export type HintState = "shown" | "done";

/**
 * What the store holds: none (null), a state, or a record this app cannot read ("foreign": damaged,
 * of another format, a newer app's), which counts as "done" and is never written over.
 */
export type StoredHint = HintState | "foreign" | null;

export function serializeHint(state: HintState): string {
  return JSON.stringify({ version: HINT_FORMAT_VERSION, state });
}

export function parseStoredHint(stored: string | null): StoredHint {
  if (stored === null) return null;
  try {
    const value = JSON.parse(stored) as { version?: unknown; state?: unknown } | null;
    if (value?.version !== HINT_FORMAT_VERSION) return "foreign";
    return value.state === "shown" || value.state === "done" ? value.state : "foreign";
  } catch {
    return "foreign";
  }
}
