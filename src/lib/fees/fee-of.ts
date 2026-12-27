import { FEE_TERMS } from "@/config/fees";
import type { WalletPayment } from "@/lib/breez/types";
import type { CardMovement } from "@/lib/card/card-movement";
import { isLegacyFunds } from "@/lib/mtpelerin/split";
import { splitAt, type AccountSplits } from "@/lib/settings/merchant";

import { feeDayOf } from "./fee-day";
import { receiptOrigin, type OriginContext } from "./receipt-origin";
import { coveredBySale, releaseOf, type SaleWindow } from "./sale-windows";

/** Whose wallet received a payment: the account's own, or a card's. */
export type FeeSubject = "account" | "card";

/** What a payment's fee depends on, besides the payment. */
export type FeeContext = OriginContext & {
  /** The account's shares and releases (its settings). */
  splits: AccountSplits;
  /** The settled sales of the split (sale-windows.ts); null while their records are not read. */
  sales: readonly SaleWindow[] | null;
  /** The transactions of the v2 wallet's coins (lowercase hex). */
  legacyTransfers: ReadonlySet<string>;
  /** Null: not read. */
  recovered: RecoveredFunds | null;
};

/** The wallet's own funds brought back to it (src/features/wallet/funds-recovery.ts). */
export type RecoveredFunds = {
  /** The transactions that did, in lowercase hex. */
  txids: Pick<ReadonlySet<string>, "has">;
  /** Every one of a deposit received up to then (Unix seconds) is in `txids`. */
  through: number;
};

/** sattle.me's fee on a payment received, in sats. */
export type PaymentFee = {
  /** On the share kept in bitcoin (a card: on all of it), due as soon as it is received. */
  keptSats: bigint;
  /**
   * On the share to convert, once kept in bitcoin instead: 0 while it waits for its sale and once
   * sold; "unknown" while whether it was sold is not read.
   */
  releasedSats: bigint | "unknown";
  /** When that share was kept in bitcoin (Unix seconds), null when it was not. */
  releasedAt: number | null;
  /** The share kept in bitcoin at the time of the payment, in percent; null for a card's wallet. */
  keptPercent: number | null;
};

/** The account's fee on the share of `amountSats` kept in bitcoin, `keptPercent` of it. */
export function keptFeeSats(amountSats: bigint, keptPercent: number): bigint {
  return (amountSats * BigInt(keptPercent) * FEE_TERMS.account.basisPoints) / 1_000_000n;
}

/**
 * sattle.me's fee on `payment`, received by the wallet of `subject`; null when it pays none: not a
 * receipt completed, before the fees' start, a transfer between the account's own wallets, the v2
 * app's funds, the wallet's own funds recovered. "unknown" while that cannot be told: never a fee
 * then. The same on every device, and never changed by anything but "Keep in bitcoin".
 */
export function feeOf(
  payment: WalletPayment,
  subject: FeeSubject,
  context: FeeContext
): PaymentFee | null | "unknown" {
  const terms = FEE_TERMS[subject];
  const { amountSats, network, timestamp } = payment;
  if (payment.direction !== "receive" || payment.status !== "completed") return null;
  if (amountSats <= 0n || network === "unknown" || feeDayOf(timestamp) < terms.firstDay) {
    return null;
  }
  if (subject === "account" && isLegacyFunds(payment, context.legacyTransfers)) return null;
  if (network === "bitcoin") {
    // Without its transaction yet: not final.
    if (payment.txId === undefined) return null;
    if (context.recovered?.txids.has(payment.txId.toLowerCase())) return null;
    if (context.recovered === null || timestamp > context.recovered.through) return "unknown";
  }
  if (network === "spark") {
    if (!terms.spark) return null;
    const origin = receiptOrigin(payment, context);
    if (origin !== "external") return origin === "internal" ? null : "unknown";
  }
  const wholeSats = (amountSats * terms.basisPoints) / 10_000n;
  if (subject === "card") {
    return { keptSats: wholeSats, releasedSats: 0n, releasedAt: null, keptPercent: null };
  }
  const keptPercent = splitAt(context.splits, timestamp);
  const keptSats = keptFeeSats(amountSats, keptPercent);
  const waitsOrSold = { keptSats, releasedSats: 0n, releasedAt: null, keptPercent };
  const release = keptPercent < 100 ? releaseOf(timestamp, context.splits.splitReleases) : null;
  if (release === null) return waitsOrSold;
  if (context.sales === null) return { ...waitsOrSold, releasedSats: "unknown" };
  if (coveredBySale(timestamp, context.sales)) return waitsOrSold;
  // Both together: 1 % of the whole payment, rounded down once.
  return { keptSats, releasedSats: wholeSats - keptSats, releasedAt: release.at, keptPercent };
}

/**
 * The fee on `movement` of a card, as feeOf tells it of its payment, for the devices that read the
 * card's history from the relays; null when it pays none. Its caller leaves out the funds recovered,
 * which a movement does not tell.
 */
export function cardFeeOf(
  movement: Pick<CardMovement, "kind" | "way" | "at" | "amountSats">
): bigint | null {
  const { basisPoints, firstDay } = FEE_TERMS.card;
  // "main": a Spark transfer, from the account's own balance.
  if (movement.kind !== "recharge" || movement.way === "main") return null;
  if (feeDayOf(Math.floor(movement.at / 1000)) < firstDay) return null;
  return (movement.amountSats * basisPoints) / 10_000n;
}

/** What `fee` comes to, as far as known. */
export function feeTotal(fee: PaymentFee): bigint {
  return fee.keptSats + (fee.releasedSats === "unknown" ? 0n : fee.releasedSats);
}
