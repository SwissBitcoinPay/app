import { decimalString, type MtpDecimal } from "./decimal";
import { isMtpEnvironment, type MtpEnvironment } from "./environment";
import { readOrder } from "./guards";
import type { MtpOrder } from "./types";

/*
 * The orders this device keeps of a Mt Pelerin profile (orders-store.ts), so that opening the app
 * again does not read the year again: every order created in each of its periods. Those not settled
 * when they were read (sale.ts orderSettled) are read again before anything shows them
 * (orders-book.ts). Pure.
 */

/** Format of the record. A change of format needs a new version and a migration. */
export const MTP_ORDERS_VERSION = 1;

export type StoredOrders = {
  /** The Mt Pelerin, and its profile, they are the orders of: another's are never used. */
  environment: MtpEnvironment;
  personId: string;
  /**
   * The periods whose orders are all here, oldest first, `until` excluded, in Unix seconds: one, or
   * more while a long reading was cut (orders-book.ts). Of what is between them nothing is known.
   */
  periods: { from: number; until: number }[];
  orders: MtpOrder[];
};

const amount = (decimal: MtpDecimal | null) => (decimal === null ? null : decimalString(decimal));

/** An order as the record writes it: its fields in this order, its amounts as exact texts. */
function rowOf(order: MtpOrder): unknown[] {
  return [
    order.id,
    order.shortId,
    order.type,
    order.status,
    order.sourceCurrency,
    amount(order.sourceAmount),
    order.destCurrency,
    amount(order.destAmount),
    amount(order.sourceWithFees),
    amount(order.rate),
    order.network,
    order.beneficiaryId,
    order.createdAt,
    order.expiresAt,
    order.transactionStatus,
    order.oid,
    order.paymentHash
  ];
}

/**
 * The order of `row`, read by the guard of Mt Pelerin's own answers (guards.ts). Throws for a row
 * that is not exactly the one this order is written as: a field damaged is never read as absent.
 */
function orderOf(row: unknown): MtpOrder {
  if (!Array.isArray(row)) throw new Error("Not an order's row");
  const time = (seconds: unknown) =>
    seconds === null ? null : new Date(Number(seconds) * 1000).toISOString();
  const order = readOrder({
    id: row[0],
    short_id: row[1],
    type: row[2],
    status: row[3],
    source_currency: row[4],
    source_amount: row[5],
    dest_currency: row[6],
    dest_amount: row[7],
    source_amount_with_fees: row[8],
    rate: row[9],
    network: row[10],
    beneficiary_id: row[11],
    creation_date: time(row[12]),
    expiration_date: time(row[13]),
    transaction: row[14] === null ? null : { status: row[14] },
    options: { oid: row[15] },
    hash: row[16]
  });
  if (JSON.stringify(rowOf(order)) !== JSON.stringify(row)) throw new Error("A damaged order");
  return order;
}

export function serializeMtpOrders(record: StoredOrders): string {
  return JSON.stringify({
    version: MTP_ORDERS_VERSION,
    environment: record.environment,
    personId: record.personId,
    periods: record.periods.map(({ from, until }) => [from, until]),
    orders: record.orders.map(rowOf)
  });
}

/** The periods of `value`. Throws unless each ends after it starts, and before the next one. */
function periodsOf(value: unknown): StoredOrders["periods"] {
  if (!Array.isArray(value)) throw new Error("No periods");
  let last = -Infinity;
  return value.map((period: unknown) => {
    const [from, until] = Array.isArray(period) ? (period as unknown[]) : [];
    if (!Number.isSafeInteger(from) || !Number.isSafeInteger(until)) throw new Error("No period");
    const read = { from: from as number, until: until as number };
    if (read.from < last || read.from >= read.until) throw new Error("Periods out of order");
    last = read.until;
    return read;
  });
}

/**
 * The stored record: null when absent, "newer" for a newer format (never written over), "damaged"
 * when any of it is not as this app writes it at `nowSeconds` (an order out of the periods, a
 * period not over): it is then ignored whole, never read in part.
 */
export function parseMtpOrders(
  text: string | null,
  nowSeconds: number
): StoredOrders | null | "newer" | "damaged" {
  if (text === null) return null;
  try {
    const value = JSON.parse(text) as Record<string, unknown>;
    if (typeof value.version === "number" && value.version > MTP_ORDERS_VERSION) return "newer";
    const { version, environment, personId, orders } = value;
    if (
      version !== MTP_ORDERS_VERSION ||
      !isMtpEnvironment(environment) ||
      typeof personId !== "string" ||
      !Array.isArray(orders)
    ) {
      return "damaged";
    }
    const periods = periodsOf(value.periods);
    const record: StoredOrders = { environment, personId, periods, orders: orders.map(orderOf) };
    const kept =
      periods.every(({ until }) => until <= nowSeconds) &&
      record.orders.every(({ createdAt }) =>
        periods.some(({ from, until }) => createdAt >= from && createdAt < until)
      );
    return kept ? record : "damaged";
  } catch {
    return "damaged";
  }
}
