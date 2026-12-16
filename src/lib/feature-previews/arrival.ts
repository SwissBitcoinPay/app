import { getAppInfo } from "@/lib/app-info";
import { logFailure } from "@/lib/log/log";

import { isSinceVersion } from "./record";
import { loadStoredPreviews, saveStoredPreviews } from "./state-store";

/**
 * A profile new to the app (an account created just now, an employee's profile that came to the
 * device): the feature previews of the app's version and of the earlier ones are not new to it.
 * Written into the device's copy of `slot` (the slot in use by default) when it has none; the
 * account's record takes it at its next sync (src/features/feature-previews/sync.ts). A profile
 * already there has no copy: it sees the recent previews. Never rejects (a failure is logged).
 */
export async function notePreviewsArrival(slot?: number): Promise<void> {
  try {
    if ((await loadStoredPreviews(slot)) !== null) return;
    const { version } = getAppInfo();
    await saveStoredPreviews({ since: isSinceVersion(version) ? version : null, seen: [] }, slot);
  } catch (error) {
    logFailure("Noting the start of the feature previews failed", error);
  }
}
