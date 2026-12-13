import {
  parseStoredHint,
  PROFILES_HINT_KEY,
  serializeHint,
  type HintState,
  type StoredHint
} from "./hint-format";

/** Same API as hint-store.ts, in this browser's `localStorage`. */

export async function loadHint(): Promise<StoredHint> {
  return parseStoredHint(localStorage.getItem(PROFILES_HINT_KEY));
}

export async function saveHint(state: HintState): Promise<void> {
  localStorage.setItem(PROFILES_HINT_KEY, serializeHint(state));
}
