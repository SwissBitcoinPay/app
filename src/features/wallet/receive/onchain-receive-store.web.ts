import { RECEIVE_ONCHAIN_KEY } from "./onchain-receive-format";

/** Same API as onchain-receive-store.ts, in this browser's `localStorage`. */

export async function loadReceiveOnchain(): Promise<string | null> {
  return localStorage.getItem(RECEIVE_ONCHAIN_KEY);
}

export async function saveReceiveOnchain(serialized: string): Promise<void> {
  localStorage.setItem(RECEIVE_ONCHAIN_KEY, serialized);
}
