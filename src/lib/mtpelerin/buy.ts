import { BUY_AWAITED_MS } from "@/config/mtpelerin";

import type { BuyMeans } from "./buy-link";
import { decimalToInteger, type MtpDecimal } from "./decimal";
import type { MtpOrder, MtpTransactionGroup } from "./types";

/*
 * A card's top-ups from the bank as Mt Pelerin tells them (buy-link.ts made them on its page): the
 * transactions delivering to the card's Lightning account at Mt Pelerin, read as its status page
 * reads them (§5.G of its API), and the last purchase ordered there and not paid yet, its bank
 * transfer awaited (an order without a transaction: a transfer's own transaction is made as its
 * funds arrive). A state never told is "in progress", never "delivered". Pure.
 */

export type TopUpState =
  /** Ordered, its bank transfer not received yet. */
  | "awaited"
  /** Paid, its sats being sent. */
  | "received"
  /** Its delivery postponed by Mt Pelerin, expected within the week. */
  | "delayed"
  /** Held by Mt Pelerin's checks: its e-mails say what it needs. */
  | "review"
  | "delivered"
  | "cancelled"
  /** Its payment being returned. */
  | "refunding"
  | "refunded"
  /** A state Mt Pelerin tells that is none of these. */
  | "inProgress";

export type CardTopUp = {
  /** The transaction's id, or the awaited order's. */
  id: string;
  state: TopUpState;
  /** Null: Mt Pelerin's tags say neither. */
  means: BuyMeans | null;
  /** What was paid, in its currency; null while not told. */
  paid: { amount: MtpDecimal; currency: string } | null;
  /** The sats delivered or to be, as Mt Pelerin tells them; null while not told. */
  sats: bigint | null;
  /** The rate applied, sats per unit of the paid currency; null while not told. */
  rate: MtpDecimal | null;
  /** Unix seconds. */
  createdAt: number;
  /** When it was delivered (Unix seconds), once it was and Mt Pelerin tells when. */
  deliveredAt: number | null;
};

/** The top-ups that are over: delivered, cancelled or refunded. */
const ENDED: ReadonlySet<TopUpState> = new Set(["delivered", "cancelled", "refunded"]);

export function isTopUpEnded(topUp: CardTopUp): boolean {
  return ENDED.has(topUp.state);
}

/** The state of `group`, as Mt Pelerin's status page reads it. */
export function topUpState(group: MtpTransactionGroup): TopUpState {
  const { currentStatus: current, inStatus, outStatus } = group;
  if (current === "finished") return "delivered";
  // Its funds returned: told by the transaction or by its incoming side (§5.G).
  if (current === "refunded" || inStatus === "refunded") return "refunded";
  const refunding = (status: string | null) =>
    status === "waiting_refund" || status === "validated_refund";
  if (refunding(current) || refunding(inStatus)) return "refunding";
  if (current === "rejected" || current === "cancelled" || current === "deleted") {
    return "cancelled";
  }
  if (outStatus === "delayed") return "delayed";
  if (current === "onhold" || inStatus === "onhold") return "review";
  if (current === "pending") return "received";
  return "inProgress";
}

function meansOf(group: MtpTransactionGroup): BuyMeans | null {
  if (group.tags.includes("card")) return "card";
  if (group.tags.includes("bank") || group.tags.includes("onramp")) return "transfer";
  return null;
}

/** `amount` of `currency` in sats: "sat" as it is, "BTC" to its 8 decimals; null otherwise. */
function satsOf(amount: MtpDecimal | null, currency: string | null): bigint | null {
  if (amount === null || currency === null) return null;
  if (currency.toLowerCase() === "sat") return decimalToInteger(amount);
  if (currency.toUpperCase() === "BTC" && amount.scale <= 8) {
    return amount.units * 10n ** BigInt(8 - amount.scale);
  }
  return null;
}

/** The rate in sats per unit of the paid currency, from Mt Pelerin's destination per source unit. */
function satsRateOf(rate: MtpDecimal | null, destCurrency: string | null): MtpDecimal | null {
  if (rate === null || destCurrency === null) return null;
  if (destCurrency.toLowerCase() === "sat") return rate;
  if (destCurrency.toUpperCase() === "BTC") {
    return rate.scale >= 8
      ? { units: rate.units, scale: rate.scale - 8 }
      : { units: rate.units * 10n ** BigInt(8 - rate.scale), scale: 0 };
  }
  return null;
}

function topUpOf(group: MtpTransactionGroup): CardTopUp {
  const state = topUpState(group);
  return {
    id: group.id,
    state,
    means: meansOf(group),
    paid:
      group.sourceAmount !== null && group.sourceCurrency !== null
        ? { amount: group.sourceAmount, currency: group.sourceCurrency }
        : null,
    sats: satsOf(group.destAmount, group.destCurrency),
    rate: satsRateOf(group.rate, group.destCurrency),
    createdAt: group.createdAt,
    deliveredAt: state === "delivered" ? group.outChangedAt : null
  };
}

/** The price of 1 BTC from a rate in sats per unit (CardTopUp `rate`), rounded half up. */
export function btcPriceOfSatsRate(rate: MtpDecimal): bigint | null {
  if (rate.units === 0n) return null;
  const dividend = 100_000_000n * 10n ** BigInt(rate.scale);
  return (dividend + rate.units / 2n) / rate.units;
}

/**
 * The top-ups of the card whose Lightning account at Mt Pelerin is `accountId`, newest first:
 * its transactions among `groups` (another account's, a sale's, are not its), and the last purchase
 * among `orders` delivering to it that has no transaction yet nor any of the card's since it was
 * ordered, within BUY_AWAITED_MS of `nowMs`, its transfer awaited (one at most: its reference
 * serves every transfer). `current`: those not over; `ended`: delivered, cancelled or refunded.
 */
export function cardTopUps({
  groups,
  orders,
  accountId,
  nowMs
}: {
  groups: readonly MtpTransactionGroup[];
  orders: readonly MtpOrder[];
  accountId: string;
  nowMs: number;
}): { current: CardTopUp[]; ended: CardTopUp[] } {
  const own = groups
    .filter((group) => group.destIdentifier === accountId && !group.tags.includes("offramp"))
    .map(topUpOf);
  const latest = Math.max(-Infinity, ...own.map((topUp) => topUp.createdAt));
  const since = Math.floor((nowMs - BUY_AWAITED_MS) / 1000);
  const awaited = orders
    .filter(
      (order) =>
        order.type === "buy" &&
        order.beneficiaryId === accountId &&
        order.transactionStatus === null &&
        (order.status === "pending" || order.status === "validated") &&
        order.createdAt >= since &&
        order.createdAt > latest
    )
    .sort((a, b) => b.createdAt - a.createdAt)[0];
  const all: CardTopUp[] = awaited
    ? [
        {
          id: awaited.id,
          state: "awaited",
          means: "transfer",
          paid: { amount: awaited.sourceAmount, currency: awaited.sourceCurrency },
          sats: null,
          rate: null,
          createdAt: awaited.createdAt,
          deliveredAt: null
        },
        ...own
      ]
    : own;
  all.sort((a, b) => b.createdAt - a.createdAt);
  return {
    current: all.filter((topUp) => !isTopUpEnded(topUp)),
    ended: all.filter(isTopUpEnded)
  };
}
