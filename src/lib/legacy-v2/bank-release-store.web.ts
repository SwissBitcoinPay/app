import { LEGACY_BANK_RELEASE_KEY } from "./bank-release-format";

/** Same API as bank-release-store.ts, in this browser's `localStorage`. */

export async function readBankReleaseText(): Promise<string | null> {
  return localStorage.getItem(LEGACY_BANK_RELEASE_KEY);
}

export async function writeBankReleaseText(text: string): Promise<void> {
  localStorage.setItem(LEGACY_BANK_RELEASE_KEY, text);
}
