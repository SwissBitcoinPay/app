import { getAppInfo } from "@/lib/app-info";
import { logFailure } from "@/lib/log/log";

import { isSinceVersion } from "./record";
import { loadStoredPreviews, saveStoredPreviews } from "./state-store";

/**
 * An account created just now: the feature previews of the app's version and of the earlier ones
 * are not new to it. Written into the device's copy of the slot in use when it has none; the
 * account's record takes it at its next sync (src/features/feature-previews/sync.ts). An account
 * already there has no copy: it sees the recent previews. Never rejects (a failure is logged).
 */
export async function notePreviewsArrival(): Promise<void> {
  try {
    if ((await loadStoredPreviews()) !== null) return;
    const { version } = getAppInfo();
    await saveStoredPreviews({ since: isSinceVersion(version) ? version : null, seen: [] });
  } catch (error) {
    logFailure("Noting the start of the feature previews failed", error);
  }
}
