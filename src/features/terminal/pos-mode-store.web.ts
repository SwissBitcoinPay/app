import { slotKey } from "@/lib/profiles/slots";

import {
  POS_MODE_STORE_KEY,
  parseStoredPosMode,
  serializePosMode,
  type PosMode
} from "./pos-mode-format";

/** Same API as pos-mode-store.ts, in this browser's `localStorage`. */

export async function loadPosMode(): Promise<PosMode | null> {
  try {
    return parseStoredPosMode(localStorage.getItem(slotKey(POS_MODE_STORE_KEY)));
  } catch {
    return null;
  }
}

export async function savePosMode(mode: PosMode): Promise<void> {
  localStorage.setItem(slotKey(POS_MODE_STORE_KEY), serializePosMode(mode));
}
