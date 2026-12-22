import {
  CONTACT_GAP_LIMIT,
  CONTACT_MAX_SCAN_ADDRESSES,
  CONTACT_SCAN_CONCURRENCY,
  CONTACT_SCAN_RESUME_MS
} from "@/config/contacts";
import { addressScanPace, readAddressPaced } from "@/features/onchain/scan-pace";
import { fetchAddressUsed } from "@/lib/onchain/address-coins";
import { extendedKeyAddress, type AddressScript } from "@/lib/onchain/extended-key";
import type { PacePause } from "@/lib/onchain/pace";

/*
 * The first address of an extended key's receiving chain no transaction ever paid, looked for once,
 * when its contact is created or its key or format changes: from index 0, CONTACT_SCAN_CONCURRENCY
 * addresses at a time, until CONTACT_GAP_LIMIT unused ones in a row (CONTACT_MAX_SCAN_ADDRESSES at
 * most). After it, the app counts the addresses it pays (src/features/contacts/contacts.ts).
 *
 * Each address on the device's explorer at the app's pace (scan-pace.ts): a refusal of the explorer
 * waits the pause it asked for, its silence a pause too while it answered shortly before, and the
 * same address is read again, never skipping one; any other failure is tried again once, then the
 * look rejects, never with an index guessed. A look that did not end (a failure, the editor left)
 * is taken up where it stopped by the next one of the same key and format within
 * CONTACT_SCAN_RESUME_MS. In memory only.
 */

/** Where a look stands: the addresses read, and the pause it waits (pace.ts). */
export type KeyScanProgress = { read: number; pause: PacePause | null };

/** More than CONTACT_MAX_SCAN_ADDRESSES addresses would be read: no index is told. */
export class KeyScanTooLongError extends Error {
  constructor() {
    super("The key's addresses are used beyond the look's limit");
    this.name = "KeyScanTooLongError";
  }
}

type ScanPoint = {
  key: string;
  script: AddressScript;
  since: number;
  /** The index after the last used address found. */
  next: number;
  /** The next index to read. */
  index: number;
  read: number;
};

/** The look to take up; none while a look holds it. */
let resumable: ScanPoint | null = null;

/** For the tests: no look is taken up, the pace starts afresh. */
export function resetKeyScans(): void {
  resumable = null;
  addressScanPace.reset();
}

function takeScan(key: string, script: AddressScript): ScanPoint {
  const now = Date.now();
  const held = resumable;
  if (
    held &&
    held.key === key &&
    held.script === script &&
    now >= held.since &&
    now - held.since < CONTACT_SCAN_RESUME_MS
  ) {
    resumable = null;
    return held;
  }
  return { key, script, since: now, next: 0, index: 0, read: 0 };
}

/**
 * The index of the first unused address of `key`'s receiving chain in `script` (see above).
 * `onProgress`: told of each address read and each pause. Once `signal` aborts, no address is read
 * any more and the look rejects. Rejects with KeyScanTooLongError, or the explorer's failure.
 */
export async function findFirstUnusedIndex(
  key: string,
  script: AddressScript,
  { onProgress, signal }: { onProgress?: (progress: KeyScanProgress) => void; signal?: AbortSignal }
): Promise<number> {
  const point = takeScan(key, script);
  const tell = () => onProgress?.({ read: point.read, pause: addressScanPace.paused() });
  tell();
  const unsubscribe = addressScanPace.subscribe(tell);
  try {
    while (point.index - point.next < CONTACT_GAP_LIMIT) {
      if (point.index >= CONTACT_MAX_SCAN_ADDRESSES) throw new KeyScanTooLongError();
      if (signal?.aborted) throw new Error("The look was left");
      const batch = Array.from(
        { length: Math.min(CONTACT_SCAN_CONCURRENCY, CONTACT_MAX_SCAN_ADDRESSES - point.index) },
        (_, offset) => point.index + offset
      );
      // Waited for whole before it rejects: a look that ended leaves no read of its own behind.
      const settled = await Promise.allSettled(
        batch.map(async (at) => {
          const address = extendedKeyAddress(key, script, at);
          const used = await readAddressPaced((api) => fetchAddressUsed(api, address), {
            signal
          });
          point.read += 1;
          tell();
          return { at, used };
        })
      );
      const failed = settled.find((result) => result.status === "rejected");
      if (failed) throw failed.reason;
      for (const result of settled) {
        if (result.status === "fulfilled" && result.value.used) {
          point.next = Math.max(point.next, result.value.at + 1);
        }
      }
      point.index += batch.length;
    }
    return point.next;
  } finally {
    unsubscribe();
    resumable = point;
  }
}
