import { accountSlotOf } from "./registry-format";
import { loadStoredProfiles } from "./registry-store";

/**
 * The account's profile slot as stored (registry-format.ts), for what runs without the app's
 * launch: the iOS extension's engine (src/lib/engine/card-wake.ts) reads the account's relays
 * there. Slot 0 when the device keeps no record, an unreadable one or a newer app's: where an app
 * from before profiles kept them. Never rejects.
 */
export async function storedAccountSlot(): Promise<number> {
  try {
    const stored = await loadStoredProfiles();
    if (stored !== null && stored !== "newer" && stored !== "unreadable") {
      return accountSlotOf(stored) ?? 0;
    }
  } catch {
    // Slot 0, as below.
  }
  return 0;
}
