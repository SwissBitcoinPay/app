import { SPLIT_ORDERS_FIRST_SPAN_MS } from "@/config/mtpelerin";
import type { WalletPayment } from "@/lib/breez/types";
import type { MtpDecimal } from "@/lib/mtpelerin/decimal";
import {
  chfLeftMinor,
  isIdentified,
  limitsFrom,
  productMinor,
  sellLimits
} from "@/lib/mtpelerin/limits";
import { wiresSomething } from "@/lib/mtpelerin/transfer-fee";
import {
  SPLIT_CLOCK_GAP_SECONDS,
  lastSplitCheckpoint,
  orderFunded,
  paidHashes,
  splitCheckpointOf,
  splitDue,
  splitOid,
  splitWithin,
  unfundedSplitOrder,
  type PendingSplit,
  type SplitDue
} from "@/lib/mtpelerin/split";
import type { MtpBankAccount, MtpEstimate, MtpOrder, MtpPerson } from "@/lib/mtpelerin/types";

import type { SaleQuoteRead, SellFlow } from "./flow";

/*
 * The split's sale proposed (src/lib/mtpelerin/split.ts): read once the account is open, its wallet
 * connected and "Sell" ready (the Lightning address proven, a bank account), from what waits for its
 * sale (the wallet's payments, the sales' records, src/features/fees/ledger-read.ts) and Mt
 * Pelerin's orders. What is proposed is the fiat share of what waits, as a deferred sell (its francs
 * join the bank account's balance at Mt Pelerin, wired in one transfer once it reaches Mt Pelerin's
 * threshold, the equivalent of 50 CHF), of its oldest receipts only when it cannot all be sold now,
 * and then why:
 * - "limit": the profile is not identified at Mt Pelerin, whose limits leave less: the
 *   merchant sells what they leave, or is identified first (Mt Pelerin's own pages);
 * - "balance": the wallet no longer holds the share (sats sent since).
 * The other receipts wait for the next sale (split.ts). The payment's Lightning fees are paid from
 * the balance, over the sats sold, and are known only from the order's invoice: its order is made
 * again for what the balance holds less those fees when it does not hold both (quoteSplitSale).
 */

export type SplitOffer = {
  /**
   * Since when (Unix seconds) the receipts are counted: the last sale's checkpoint or the last
   * release, else the split's start.
   */
  since: number;
  /** The receipts the sale counts, and their share. */
  due: SplitDue;
  /** The bank account the sale goes to. */
  account: MtpBankAccount;
  /** Why not all that waits is proposed, only its oldest receipts; null when all of it is. */
  short: "limit" | "balance" | null;
  /**
   * Mt Pelerin's estimate of the sale of the share, indicative: the notice tells it; the panel
   * makes the order (quoteSplitSale) and shows the order's own figures, at the rate it locks.
   */
  estimate: MtpEstimate;
};

export type SplitRead =
  /** Nothing to propose: nothing waits, or a share too small to wire anything. */
  | { kind: "none" }
  | { kind: "offer"; offer: SplitOffer }
  /**
   * A share is due, and Mt Pelerin's limits without an identity verification leave too little for
   * its oldest receipt (the month's or the year's are used up): the merchant is identified first.
   */
  | {
      kind: "identify";
      since: number;
      due: SplitDue;
      account: MtpBankAccount;
    };

export type SplitDeps = {
  /** "Sell"'s flow, ready. */
  flow: SellFlow;
  person: MtpPerson;
  /** The bank account of the sale. */
  account: MtpBankAccount;
  /** What waits for its sale (split.ts pendingSplit), the wallet synced. */
  pending: PendingSplit;
  /** Every payment of the account's wallet created at or after `since` (Unix seconds). */
  readPayments: (since: number) => Promise<WalletPayment[]>;
  nowMs: () => number;
};

/**
 * The wallet's payments as readSplitOffer needs them: read once from the earliest time asked for
 * (WalletPayment.timestamp, Unix seconds), every later ask for a time after it answered from that
 * read. What is asked for is the hashes its payments of the orders' invoices paid.
 */
type WalletRead = (since: number) => Promise<Set<string>>;

function walletRead(readPayments: SplitDeps["readPayments"]): WalletRead {
  let read: { since: number; paid: Set<string> } | null = null;
  return async (since) => {
    if (read === null || since < read.since) {
      read = { since, paid: paidHashes(await readPayments(since)) };
    }
    return read.paid;
  };
}

/**
 * The earliest time the wallet's payments of `orders`' invoices may bear: their creation, less the
 * clocks' gap.
 */
function paymentsSince(orders: readonly MtpOrder[]): number {
  return Math.min(...orders.map((order) => order.createdAt)) - SPLIT_CLOCK_GAP_SECONDS;
}

/**
 * The checkpoint of the last split's sale among `orders`, null when none of them sold anything:
 * one Mt Pelerin received the funds of, or one the wallet paid (or pays) the invoice of. The wallet
 * is read only when one without funds would be later than the last funded one, from the earliest
 * of those: whether it sold decides.
 */
async function settledCheckpoint(
  orders: readonly MtpOrder[],
  wallet: WalletRead
): Promise<number | null> {
  const asOrders = (list: readonly MtpOrder[]) =>
    list.map((order) => ({
      oid: order.oid,
      paymentHash: order.paymentHash,
      funded: orderFunded(order)
    }));
  const funded = lastSplitCheckpoint(asOrders(orders), new Set());
  const later = orders.filter(
    (order) =>
      unfundedSplitOrder(order) &&
      order.paymentHash !== null &&
      (funded === null || (splitCheckpointOf(order.oid) ?? 0) > funded)
  );
  if (later.length === 0) return funded;
  const paid = await wallet(paymentsSince(later));
  return lastSplitCheckpoint(asOrders(orders), paid);
}

/** Every order made from `fromMs` to now, as flow.ts `allOrders` lists them. */
type OrdersRead = { fromMs: number; orders: MtpOrder[] };

/**
 * The checkpoint of the last split's sale made since `sinceMs` (`last`), looked for among Mt
 * Pelerin's orders from the latest back: a period at a time, each four times the one before, down
 * to `sinceMs`. The first period that holds one ends the search: a sale counts what came after the
 * one before it, so a later sale's checkpoint is the later one. `last` null when none was made;
 * `read`: the orders read on the way, every one from its start to now (the limits count them
 * rather than read them again). Rejects when the wallet cannot be read: never a sale guessed
 * unpaid.
 */
async function lastCheckpointSince(
  flow: SellFlow,
  sinceMs: number,
  nowMs: number,
  wallet: WalletRead
): Promise<{ last: number | null; read: OrdersRead }> {
  const read: OrdersRead = { fromMs: nowMs, orders: [] };
  // The first period ends now (its orders made meanwhile too), each next one where the last began.
  let end: number | undefined;
  let span = SPLIT_ORDERS_FIRST_SPAN_MS;
  for (;;) {
    const start = Math.max(sinceMs, (end ?? nowMs) - span);
    const orders = await flow.allOrders(start, end);
    read.fromMs = start;
    read.orders.push(...orders);
    end = start;
    const last = await settledCheckpoint(orders, wallet);
    if (last !== null || start <= sinceMs) return { last, read };
    span *= 4;
  }
}

/**
 * The orders the limits count (from `fromMs`, limits.ts `limitsFrom`): those `read` holds, and only
 * those before it read now. A split's order without funds whose rate is still locked counts only
 * while the wallet pays or paid its invoice: the one a panel made and nobody paid sells nothing (the
 * others, without funds and their rate ended, count for nothing in limits.ts already).
 */
async function limitOrders(
  flow: SellFlow,
  read: OrdersRead,
  fromMs: number,
  nowSeconds: number,
  wallet: WalletRead
): Promise<MtpOrder[]> {
  const from = Math.floor(fromMs / 1000);
  const before = read.fromMs <= fromMs ? [] : await flow.allOrders(fromMs, read.fromMs);
  const orders = [...read.orders.filter((order) => order.createdAt >= from), ...before];
  const locked = orders.filter(
    (order) =>
      unfundedSplitOrder(order) && (order.expiresAt === null || order.expiresAt > nowSeconds)
  );
  if (locked.length === 0) return orders;
  const paid = await wallet(paymentsSince(locked));
  return orders.filter(
    (order) =>
      !locked.includes(order) || (order.paymentHash !== null && paid.has(order.paymentHash))
  );
}

/**
 * The most sats whose gross value in francs, at `rate` (CHF per sat, before fees) and rounded up as
 * the limits count it (limits.ts), is within `leftMinor` centimes.
 */
function satsWithin(leftMinor: number, rate: MtpDecimal): bigint {
  if (rate.units <= 0n || leftMinor <= 0) return 0n;
  let sats = (BigInt(leftMinor) * 10n ** BigInt(rate.scale)) / (rate.units * 100n);
  while (sats > 0n) {
    const gross = productMinor({ units: sats, scale: 0 }, rate);
    if (gross !== null && gross <= leftMinor) break;
    sats -= 1n;
  }
  return sats;
}

/**
 * Whether Mt Pelerin's limits without an identity verification (limits.ts) are told for this
 * sale: not for a profile identified, nor for a sale in another currency than francs (no cap is
 * guessed: Mt Pelerin refuses an order over its limits anyway).
 */
function limitsApply({ person, account }: Pick<SplitDeps, "person" | "account">): boolean {
  return !isIdentified(person) && account.currency === "CHF";
}

/** Reads what the split proposes now. Rejects when the wallet or Mt Pelerin cannot be read. */
export async function readSplitOffer(deps: SplitDeps): Promise<SplitRead> {
  const { flow, account, pending, readPayments, nowMs } = deps;
  if (pending.due === null) return { kind: "none" };
  const now = nowMs();
  const nowSeconds = Math.floor(now / 1000);
  const wallet = walletRead(readPayments);
  // A sale whose record the relays lost is told by its order: its receipts are never sold twice.
  const found = await lastCheckpointSince(flow, pending.since * 1000, now, wallet);
  const since = Math.max(pending.since, found.last ?? 0);
  const receipts = pending.receipts.filter(({ timestamp }) => timestamp > since);
  const whole = splitDue(receipts);
  if (whole === null) return { kind: "none" };

  let estimate = await flow.estimate(whole.dueSats, account.currency);
  let short: SplitOffer["short"] = null;
  let maxSats = whole.dueSats;
  // What the limits leave, from the orders they count: those the search above read are not read
  // again.
  const fromMs = limitsFrom(new Date(now)) * 1000;
  const leftMinor = limitsApply(deps)
    ? chfLeftMinor(
        sellLimits(await limitOrders(flow, found.read, fromMs, nowSeconds, wallet), new Date(now))
      )
    : null;
  if (leftMinor !== null && estimate.rate !== null) {
    const within = satsWithin(leftMinor, estimate.rate);
    if (within < maxSats) {
      maxSats = within;
      short = "limit";
    }
  }
  // The share within the balance; its payment's fees are taken at its quote (quoteSplitSale).
  const balance = await flow.balance();
  if (balance < maxSats) {
    maxSats = balance;
    short = "balance";
  }
  const due = short === null ? whole : splitWithin(receipts, maxSats);
  if (due !== null && due.dueSats !== whole.dueSats) {
    estimate = await flow.estimate(due.dueSats, account.currency);
  }
  // A deferred sell: no transfer fee of its own (transfer-fee.ts).
  if (due === null || !wiresSomething(estimate.destAmount, account.currency, 0)) {
    // Nothing the limits leave would wire anything: identified, the whole share could be sold.
    return short === "limit" ? { kind: "identify", since, due: whole, account } : { kind: "none" };
  }
  return { kind: "offer", offer: { since, due, account, short, estimate } };
}

/**
 * How many times the split's order is made again for the balance less its invoice's fees: the
 * fees of a smaller invoice are rarely more, and once more covers that.
 */
const FEE_FIT_ATTEMPTS = 2;

/**
 * The order of `offer`'s sale: a deferred sell of its share that carries the receipts it counts
 * (split.ts `splitOid`), checked as any sale's (flow.ts `quoteSale`). Nothing is paid here. When the
 * balance covers the share but not its invoice's Lightning fees too (a fiat share of 100 % with
 * nothing else in the wallet), the order is made again for the balance, read now, less those fees,
 * as prepared by the wallet (never a guess): the sale's sats are then fewer than the share, by its
 * fees only. Less than the share left since (sats spent meanwhile), no sale: the next reading
 * proposes a smaller one. The order made before is left unpaid, as one whose rate's lock ended: it
 * sells nothing and counts for nothing (split.ts `unfundedSplitOrder`).
 */
export async function quoteSplitSale(flow: SellFlow, offer: SplitOffer): Promise<SaleQuoteRead> {
  const { dueSats, checkpoint } = offer.due;
  const terms = { oid: splitOid(offer.since, checkpoint), deferred: true };
  let read = await flow.quoteSale(dueSats, offer.account, terms);
  for (let attempt = 0; attempt < FEE_FIT_ATTEMPTS; attempt += 1) {
    if (read.ok || read.issue !== "unaffordable") return read;
    const balance = await flow.balance();
    if (balance < dueSats) return read;
    // Never more than the share: the balance may have grown since.
    const fit = balance - read.payment.feeSats;
    const sats = fit < dueSats ? fit : dueSats;
    if (sats <= 0n) return read;
    read = await flow.quoteSale(sats, offer.account, terms);
  }
  return read;
}
