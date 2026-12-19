import { slotKey } from "@/lib/profiles/slots";

import type { PreviewsKnown } from "./record";
import {
  FEATURE_PREVIEWS_KEY,
  parseStoredPreviews,
  serializePreviews,
  type StoredPreviews
} from "./state-format";

/** Same API as state-store.ts, in this browser's `localStorage`. */

export async function loadStoredPreviews(): Promise<StoredPreviews> {
  return parseStoredPreviews(localStorage.getItem(slotKey(FEATURE_PREVIEWS_KEY)));
}

export async function saveStoredPreviews(known: PreviewsKnown): Promise<void> {
  localStorage.setItem(slotKey(FEATURE_PREVIEWS_KEY), serializePreviews(known));
}
