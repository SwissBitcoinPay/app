/*
 * What the Nostr cryptography computed since the launch, and what its memos gave without computing
 * (event.ts, keys.ts, nip44.ts): each operation is synchronous JavaScript, tens of milliseconds on
 * a phone. In memory only; the journal tells the counts after an unlock (unlock-load.ts).
 */

export type NostrWork = {
  /** Signatures checked, and those known to be valid already. */
  checked: number;
  known: number;
  /** Events signed. */
  signed: number;
  /** Public keys computed, and those known already. */
  publicKeys: number;
  knownPublicKeys: number;
  /** Conversation keys a reader computed (an ECDH each), and those known already. */
  sharedKeys: number;
  knownSharedKeys: number;
};

const NONE: NostrWork = {
  checked: 0,
  known: 0,
  signed: 0,
  publicKeys: 0,
  knownPublicKeys: 0,
  sharedKeys: 0,
  knownSharedKeys: 0
};

const work: NostrWork = { ...NONE };

/** Counts one more of `kind`. */
export function countWork(kind: keyof NostrWork): void {
  work[kind] += 1;
}

/** The counts so far (a copy). */
export function nostrWork(): NostrWork {
  return { ...work };
}

/** Counts from zero again (tests). */
export function resetNostrWork(): void {
  Object.assign(work, NONE);
}
