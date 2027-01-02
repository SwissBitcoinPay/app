/**
 * Same API as read-deposits-store.ts, in this browser's `localStorage`: one entry per account. Never
 * rename the prefix.
 */
export const READ_DEPOSITS_DIR_NAME = "read-deposits";

const keyOf = (account: string) => `${READ_DEPOSITS_DIR_NAME}/${account}`;

export async function loadReadDeposits(account: string): Promise<string | null> {
  return localStorage.getItem(keyOf(account));
}

export async function saveReadDeposits(account: string, serialized: string): Promise<void> {
  localStorage.setItem(keyOf(account), serialized);
}
