import { splitWindowOf } from "@/lib/mtpelerin/split";
import type { AccountSplits, SplitRelease } from "@/lib/settings/merchant";

/*
 * What became of the share to convert of each receipt (src/lib/mtpelerin/split.ts): sold, when a
 * settled sale's window covers it; kept in bitcoin, when a release's does and no sale's; else it
 * waits for its sale. The same on every device: the sales' windows come from their records, the
 * releases from the account's settings.
 */

/** The receipts of a split's sale: those of `]since ; checkpoint]` (Unix seconds). */
export type SaleWindow = { since: number; checkpoint: number };

/** A sale as its record tells it (src/lib/mtpelerin/sale-record.ts). */
export type RecordedSplitSale = { oid: string; at: number; paymentHash: string };

/** Since when the share in force at `at` applied; 0 when it is older than the ones known. */
function splitStartAt(splits: AccountSplits, at: number): number {
  if (at > splits.splitSince) return splits.splitSince;
  return splits.formerSplits.findLast(({ since }) => since < at)?.since ?? 0;
}

/**
 * The windows of the split's sales among `sales` that the wallet paid or pays (`paid`: the payment
 * hashes of its payments that did not fail), the oldest first. An `oid` of the first version does
 * not say since when it counted: since the sale before it, or the start of the share of its time.
 */
export function saleWindows(
  sales: Iterable<RecordedSplitSale>,
  paid: ReadonlySet<string>,
  splits: AccountSplits
): SaleWindow[] {
  const windows: SaleWindow[] = [];
  const settled = [...sales]
    .flatMap(({ oid, at, paymentHash }) => {
      const window = splitWindowOf(oid);
      return window !== null && paid.has(paymentHash) ? [{ ...window, at }] : [];
    })
    .sort((a, b) => a.checkpoint - b.checkpoint);
  for (const { since, checkpoint, at } of settled) {
    windows.push({
      since: since ?? Math.max(windows.at(-1)?.checkpoint ?? 0, splitStartAt(splits, at)),
      checkpoint
    });
  }
  return windows;
}

/** Whether a settled sale covers what was received at `timestamp`. */
export function coveredBySale(timestamp: number, windows: readonly SaleWindow[]): boolean {
  return windows.some(({ since, checkpoint }) => since < timestamp && timestamp <= checkpoint);
}

/** The release that covers what was received at `timestamp`, null for none. */
export function releaseOf(
  timestamp: number,
  releases: readonly SplitRelease[]
): SplitRelease | null {
  return releases.find(({ since, through }) => since < timestamp && timestamp <= through) ?? null;
}
