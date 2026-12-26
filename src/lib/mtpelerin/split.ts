import { LEGACY_PAYOUT_COMMENT } from "@/config/legacy-v2";
import { FEE_LOOKBACK_DAYS } from "@/config/fees";
import type { WalletPayment } from "@/lib/breez/types";
import { receiptOrigin, type OriginContext } from "@/lib/fees/receipt-origin";
import type { SaleWindow } from "@/lib/fees/sale-windows";
import { splitAt, type AccountSplits } from "@/lib/settings/merchant";

import { deferredSellFunded, salePayments } from "./sale";
import type { MtpOrder } from "./types";

/*
 * The split's sale: the fiat share of what the account's wallet receives ("Split",
 * 100 − `bitcoinPercent`), sold by itself when the owner unlocks the app or accepted in "Wallet"
 * (`saleMode`, src/features/sell/). This file is what a sale counts. Pure.
 *
 * What counts (by exclusion): everything the wallet received, over Lightning, on-chain or by a
 * Spark transfer from anyone else, a deposit of the owner's included, but a card's return and the
 * funds migrated from the v2 app, which are no takings. Each receipt at the share of its time
 * (splitAt): a change of the split leaves what came before it as it was.
 *
 * Until it is sold, the share is reserved (pendingSplit): it is neither sent nor put on a card. It
 * leaves that state by a sale, or kept in bitcoin (a release, `splitReleases` of the settings),
 * which pays sattle.me's fee on it.
 *
 * Where the last sale stands is kept by the sale itself: its order at Mt Pelerin carries, as its
 * `oid` (the integrator's own internal reference), the receipts it counted: those after a time, up
 * to another (its checkpoint). Mt Pelerin gives it back with the order's payment hash on every
 * device of the owner's (`GET /orders/status`: `options.oid`, `hash`, as dev/test answers), the
 * sale's record too (sale-record.ts), and the wallet tells, on every device too, whether that hash
 * was paid. Nothing else is stored: no copy that a device could hold out of date.
 *
 * A sale that cannot take the whole share (the balance spent meanwhile, the limits without an
 * identity verification) takes the oldest receipts, each one whole (splitWithin): a receipt is
 * covered or not, never in part, and the others wait for the next sale.
 */

/**
 * The `oid` of a split's sale: this prefix, then the times its receipts came after and up to, in
 * Unix seconds. **Never change** it once released: the orders made before would no longer be read
 * as split's sales, and their receipts would be sold again. A new format gets a new prefix, the
 * former ones still read.
 */
const SPLIT_OID_PREFIX = "sattle-split-2:";

/** The times as an `oid` writes them: a checkpoint of this century's, ten digits; from 0 on. */
const SPLIT_OID = /^sattle-split-2:(0|[1-9][0-9]{0,9}):([1-9][0-9]{9})$/;

/** The first version, no longer written: its checkpoint alone. */
const SPLIT_OID_1 = /^sattle-split-1:([1-9][0-9]{9})$/;

/** The `oid` of the split's sale that counted the wallet's receipts of `]since ; checkpoint]`. */
export function splitOid(since: number, checkpoint: number): string {
  const oid = `${SPLIT_OID_PREFIX}${since}:${checkpoint}`;
  if (!Number.isSafeInteger(checkpoint) || !SPLIT_OID.test(oid) || since >= checkpoint) {
    throw new RangeError("A split's window out of range");
  }
  return oid;
}

/**
 * The receipts an order's `oid` says it counted: `]since ; checkpoint]`, `since` null for an order
 * of the first version, which does not say it; null for any other order (a sale of "Sell").
 */
export function splitWindowOf(
  oid: string | null
): { since: number | null; checkpoint: number } | null {
  if (oid === null) return null;
  const first = SPLIT_OID_1.exec(oid);
  if (first) return { since: null, checkpoint: Number(first[1]) };
  const match = SPLIT_OID.exec(oid);
  if (!match || Number(match[1]) >= Number(match[2])) return null;
  return { since: Number(match[1]), checkpoint: Number(match[2]) };
}

/** The checkpoint an order's `oid` carries; null for any other order (a sale of "Sell"). */
export function splitCheckpointOf(oid: string | null): number | null {
  return splitWindowOf(oid)?.checkpoint ?? null;
}

/** What tells the receipts the split never counts. */
export type SplitExclusions = {
  /**
   * The transactions that moved the v2 wallet's coins to the account's wallet (lowercase hex,
   * src/features/migration/transfer.ts), as the account's settings keep them.
   */
  legacyTransfers: ReadonlySet<string>;
  /** What tells a card's return from a Spark transfer of anyone else. */
  origin: OriginContext;
};

/**
 * Whether the receipt `payment` is of the v2 app's funds, no takings: a transfer of the v2 wallet's
 * coins (`legacyTransfers`), or a payout of the v2 server to the account's Lightning address, which
 * it marks with LEGACY_PAYOUT_COMMENT (LUD-12; the SDK reads the comment from the LNURL server at a
 * sync, the payment's or a later one).
 */
export function isLegacyFunds(
  payment: WalletPayment,
  legacyTransfers: ReadonlySet<string>
): boolean {
  if (payment.network === "lightning") return payment.senderComment === LEGACY_PAYOUT_COMMENT;
  // The settings keep the ids in lowercase hex: the SDK's spelling is not relied on.
  return (
    payment.network === "bitcoin" &&
    payment.txId !== undefined &&
    legacyTransfers.has(payment.txId.toLowerCase())
  );
}

/**
 * What the split makes of `payment`:
 * - "counted": a receipt over Lightning, on-chain or by a Spark transfer from outside, completed;
 * - "excluded": not a receipt, or one the split never counts: a card's return (receiptOrigin), a
 *   transfer the SDK cannot tell (WalletPayment.network "unknown"), the v2 app's funds
 *   (isLegacyFunds), or a Spark transfer whose origin could not be read for FEE_LOOKBACK_DAYS;
 * - "unsettled": a receipt that may count but cannot be told yet: still pending, on-chain without
 *   its transaction (the SDK gives it with the provider's record of the claim), which alone tells
 *   a transfer of the v2 wallet's coins, or a Spark transfer whose origin is not read.
 */
function splitPart(
  payment: WalletPayment,
  exclusions: SplitExclusions,
  nowSeconds: number
): "counted" | "excluded" | "unsettled" {
  if (payment.direction !== "receive" || payment.status === "failed") return "excluded";
  if (payment.amountSats <= 0n || payment.network === "unknown") return "excluded";
  if (isLegacyFunds(payment, exclusions.legacyTransfers)) return "excluded";
  if (payment.network === "bitcoin" && payment.txId === undefined) return "unsettled";
  if (payment.network === "spark") {
    const origin = receiptOrigin(payment, exclusions.origin);
    if (origin === "internal") return "excluded";
    if (origin === "unknown") {
      return nowSeconds - payment.timestamp > FEE_LOOKBACK_DAYS * 86_400 ? "excluded" : "unsettled";
    }
  }
  return payment.status === "completed" ? "counted" : "unsettled";
}

/** A receipt a sale counts: when it came, its sats, and its share to sell. */
export type SplitReceipt = {
  timestamp: number;
  amountSats: bigint;
  shareSats: bigint;
  /** The share, in percent: the split's of its time. */
  fiatPercent: number;
};

/** What a proposal counts: the receipts, and the share of them to sell. */
export type SplitDue = {
  /** The receipts counted, in sats. */
  receivedSats: bigint;
  /** How many receipts. */
  receipts: number;
  /** Their fiat shares, each rounded down: never more than the share. */
  dueSats: bigint;
  /**
   * The fiat share, an integer from 1 to 100: theirs when it is the same for all, else what
   * `dueSats` comes to of `receivedSats`, to the nearest percent (to tell, never to reckon with).
   */
  fiatPercent: number;
  /**
   * The time (Unix seconds) up to which the receipts are counted: the latest counted. A sale of
   * `dueSats` carries it (splitOid); the next proposal counts the receipts after it.
   */
  checkpoint: number;
};

/**
 * The receipts of `payments` (in any order) after `since` (Unix seconds) that have a share to sell,
 * each at the split of its time, the oldest first.
 *
 * Only what is settled before `nowSeconds` is counted, so that a checkpoint never passes a
 * receipt it did not count:
 * - a receipt that cannot be told yet (splitPart "unsettled") stops the count before it: settled
 *   later, it is counted then (its time is its creation's, WalletPayment.timestamp);
 * - a receipt of the current second waits: another one may still come in that second.
 */
export function splitReceipts({
  payments,
  since,
  nowSeconds,
  splits,
  exclusions
}: {
  payments: readonly WalletPayment[];
  since: number;
  nowSeconds: number;
  splits: AccountSplits;
  exclusions: SplitExclusions;
}): SplitReceipt[] {
  let before = nowSeconds;
  // One payment listed twice (two pages read while one arrived) is one receipt.
  const counted = new Map<string, SplitReceipt>();
  for (const payment of payments) {
    const { id, timestamp, amountSats } = payment;
    if (timestamp <= since) continue;
    const fiatPercent = 100 - splitAt(splits, timestamp);
    if (fiatPercent <= 0) continue;
    const part = splitPart(payment, exclusions, nowSeconds);
    if (part === "unsettled") before = Math.min(before, timestamp);
    if (part !== "counted") continue;
    counted.set(id, {
      timestamp,
      amountSats,
      shareSats: (amountSats * BigInt(fiatPercent)) / 100n,
      fiatPercent
    });
  }
  return [...counted.values()]
    .filter(({ timestamp }) => timestamp < before)
    .sort((a, b) => a.timestamp - b.timestamp);
}

/** What a sale of all of `receipts` counts; null when nothing of them is to sell. */
export function splitDue(receipts: readonly SplitReceipt[]): SplitDue | null {
  return splitWithin(receipts, null);
}

/** What `part` comes to of `whole`, to the nearest percent, from 1 to 100. */
function overallPercent(part: bigint, whole: bigint): number {
  return Math.max(1, Number((part * 200n + whole) / (whole * 2n)));
}

/**
 * What a sale of at most `maxSats` counts (null: no limit): the oldest of `receipts`, the oldest
 * first, each one whole, as many as fit, a whole second at a time (a checkpoint cannot tell two
 * receipts of one second apart). Null when nothing fits.
 */
export function splitWithin(
  receipts: readonly SplitReceipt[],
  maxSats: bigint | null
): SplitDue | null {
  let due: SplitDue | null = null;
  let receivedSats = 0n;
  let dueSats = 0n;
  let same = true;
  for (let i = 0; i < receipts.length; i += 1) {
    const receipt = receipts[i]!;
    receivedSats += receipt.amountSats;
    dueSats += receipt.shareSats;
    same &&= receipt.fiatPercent === receipts[0]!.fiatPercent;
    if (maxSats !== null && dueSats > maxSats) break;
    if (receipts[i + 1]?.timestamp === receipt.timestamp) continue;
    const { timestamp: checkpoint, fiatPercent } = receipt;
    due = {
      receivedSats,
      receipts: i + 1,
      dueSats,
      fiatPercent: same ? fiatPercent : overallPercent(dueSats, receivedSats),
      checkpoint
    };
  }
  return due !== null && due.dueSats > 0n ? due : null;
}

/**
 * From when (Unix seconds, excluded) the receipts may still be to sell: the last release, or the
 * oldest share known, which what came before never had a share of. The wallet's payments are read
 * back to it at most, less far once a settled sale is found (pendingSplit).
 */
export function pendingFloor(splits: AccountSplits): number {
  return Math.max(
    splits.formerSplits[0]?.since ?? splits.splitSince,
    splits.splitReleases.at(-1)?.through ?? 0
  );
}

/** Whether a share was ever to convert: without one, nothing is ever to sell nor was sold. */
export function everConverts(splits: AccountSplits): boolean {
  return (
    splits.bitcoinPercent < 100 || splits.formerSplits.some((former) => former.bitcoinPercent < 100)
  );
}

/** What waits for its sale: the receipts after `since`, and what a sale of them all counts. */
export type PendingSplit = { since: number; receipts: SplitReceipt[]; due: SplitDue | null };

/**
 * What waits for its sale: the share of the receipts that came after the last settled sale and the
 * last release. Null while the sales are not read (`sales` null): what waits is then not known.
 * `payments`: every payment of the wallet since then, in any order.
 */
export function pendingSplit({
  sales,
  splits,
  ...read
}: {
  payments: readonly WalletPayment[];
  splits: AccountSplits;
  /** The settled sales' windows (sale-windows.ts). */
  sales: readonly SaleWindow[] | null;
  exclusions: SplitExclusions;
  nowSeconds: number;
}): PendingSplit | null {
  if (sales === null) return null;
  const since = Math.max(pendingFloor(splits), ...sales.map(({ checkpoint }) => checkpoint));
  const receipts = splitReceipts({ ...read, splits, since });
  return { since, receipts, due: splitDue(receipts) };
}

/**
 * How much earlier than an order's creation (Mt Pelerin's clock) the wallet's payments are read for
 * its invoice's payment (the device's clock): the gap the two clocks may have.
 */
export const SPLIT_CLOCK_GAP_SECONDS = 3600;

/**
 * Whether Mt Pelerin received `order`'s funds: a transaction of its own, the order finished, or a
 * deferred sell validated (sale.ts deferredSellFunded: the split's sales are deferred sells).
 */
export function orderFunded(
  order: Pick<MtpOrder, "transactionStatus" | "status" | "type">
): boolean {
  return (
    order.transactionStatus !== null || order.status === "finished" || deferredSellFunded(order)
  );
}

/**
 * Whether `order` is a split's sale Mt Pelerin received nothing for (yet): whether it sold anything
 * is then the wallet's to tell (paidHashes), its invoice paid or being paid.
 */
export function unfundedSplitOrder(
  order: Pick<MtpOrder, "oid" | "transactionStatus" | "status" | "type">
): boolean {
  return splitCheckpointOf(order.oid) !== null && !orderFunded(order);
}

/** What a split's sale needs of an order of the profile. */
export type SplitOrder = {
  /** `options.oid`. */
  oid: string | null;
  /** `hash`: the payment hash of the order's invoice (lowercase hex). */
  paymentHash: string | null;
  /** Whether Mt Pelerin received its funds (a transaction of its own exists). */
  funded: boolean;
};

/**
 * The payment hashes the wallet paid or is paying (lowercase hex), from `payments`: a payment
 * still pending counts, so that its receipts are not proposed again while it settles; failed, it
 * no longer does.
 */
export function paidHashes(payments: readonly WalletPayment[]): Set<string> {
  return new Set(salePayments(payments).keys());
}

/**
 * The checkpoint of the last split's sale among `orders`: the latest one carried by an order that
 * was paid, as Mt Pelerin tells (`funded`) or the wallet (`paid`, paidHashes); null when none was.
 * An order never paid (its rate ended, its payment failed, the passkey dismissed) sold nothing:
 * its receipts are still to propose.
 */
export function lastSplitCheckpoint(
  orders: readonly SplitOrder[],
  paid: ReadonlySet<string>
): number | null {
  let last: number | null = null;
  for (const order of orders) {
    const checkpoint = splitCheckpointOf(order.oid);
    if (checkpoint === null) continue;
    const settled =
      order.funded || (order.paymentHash !== null && paid.has(order.paymentHash.toLowerCase()));
    if (settled && (last === null || checkpoint > last)) last = checkpoint;
  }
  return last;
}
