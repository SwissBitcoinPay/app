import type { ActivityItem } from "@/features/activity/model";
import { feeReceiptsValue } from "@/features/fees/fee-receipts";
import { satsToFiatMinor } from "@/features/wallet/model";
import type { WalletPayment } from "@/lib/breez/types";
import { decimalToMinor } from "@/lib/mtpelerin/decimal";
import type { PaymentRate } from "@/lib/rates/payment-rates";
import { currencyDigits, rateToFraction } from "@/lib/terminal/amount";

import type { TimeRange } from "./period";

/*
 * The lines of "Export" (everything done): the rows of "Wallet" whose state is final, "Paid" (a
 * sale of the point of sale, an invoice, an integration's), "Received" and "Sent" (the wallet's own
 * transfers), each as the list shows it; never "Funds recovered" (src/features/activity/model.ts)
 * nor a sale paid by bank card (its money is in Stripe).
 * Amounts stay integer sats (hard rule 3); a line's value in a currency (rowValue) is its own
 * amount (ownAmount: a sale's amount typed, a sending's sale to Mt Pelerin's order), else its sats
 * at the price of bitcoin recorded at its payment, rounded to the nearest minor unit: a value told,
 * never an amount paid (unlike v2's amount invoiced). Beside it, the price of bitcoin the line was
 * valued at (shownRate): its own price (its own amount over its sats), else the price recorded,
 * written with just the decimals that make the value again. A sale to Mt Pelerin counts at its
 * order's amount (`dest_amount`, before Mt Pelerin's transfer fee), in the currency it wires,
 * never converted: its record, written before its payment left, tells what was sold, never that
 * the transfer was made. A month of the fees sattle.me's own account received is one line, worth its
 * transfers' values together, each at the price recorded at it.
 */

const SATS_PER_BTC = 100_000_000n;

/** What a line is, by its row's source: a sale paid, a transfer received, or one sent. */
export type ExportKind = "paid" | "received" | "sent";

export type ExportRow = {
  item: ActivityItem;
  kind: ExportKind;
  /** What moved, in sats: received positive, sent negative (fees excluded, as the list). */
  sats: bigint;
  /**
   * What the wallet paid on top of a transfer it sent (its payments' fees), or sattle.me's fees on
   * what it received; null when it pays none, or while they are not known.
   */
  feeSats: bigint | null;
};

/** Why an export did not happen, for its message (ExportSheet). */
export type ExportFailure =
  /** A read of the relays without a majority's answer, or a deposit's sale not decided yet. */
  | "unread"
  /** A sale seen paid on-chain whose transaction the wallet does not know yet. */
  | "receiving";

export class ExportError extends Error {
  readonly failure: ExportFailure;

  constructor(failure: ExportFailure, options?: ErrorOptions) {
    super(`Export failed: ${failure}`, options);
    this.name = "ExportError";
    this.failure = failure;
  }
}

const KINDS = {
  pos: "paid",
  link: "paid",
  page: "paid",
  integration: "paid",
  receive: "received",
  fees: "received",
  send: "sent"
} as const;

/**
 * The lines of `items` (the owner's rows, the newest first) dated within `range`, the oldest first:
 * those done (no state), whose money the wallet's list shows (`payments`). A sale whose sats are
 * not in the balance yet is "Confirming" (model.ts), never listed here: it is a line of the period
 * its sats are credited in. A paid link none of whose payments the read listed was paid outside the
 * read (another period's line). A row done without an amount would make a wrong statement:
 * ExportError "receiving" rather than leaving it out.
 */
export function exportRows(items: readonly ActivityItem[], range: TimeRange): ExportRow[] {
  const rows: ExportRow[] = [];
  for (const item of items) {
    // "Funds recovered": the merchant's own funds back in the balance, never a line: the sales they
    // came from are lines already.
    if (item.source === "recovered") continue;
    // A sale paid by bank card: its money is in Stripe, never in the wallet, whose statement this
    // is (Stripe's own exports tell it).
    if (item.bankCard) continue;
    if (item.state !== null || item.timestamp < range.start || item.timestamp > range.end) continue;
    if (item.sats === null) throw new ExportError("receiving");
    // A row copied from the v2 account has no payment of the wallet: a line all the same.
    if (item.payments.length === 0 && !item.imported) continue;
    const kind = item.saleUntold ? "received" : KINDS[item.source];
    rows.push({
      item,
      kind,
      sats: kind === "sent" ? -item.sats : item.sats,
      // A row copied from the v2 account tells no fee: none told, never "0".
      feeSats:
        kind !== "sent"
          ? (item.sattleFee?.sats ?? null)
          : !item.imported
            ? item.payments.reduce(
                (total, payment) =>
                  payment.status === "completed" ? total + payment.feeSats : total,
                0n
              )
            : null
    });
  }
  return rows.sort(
    (a, b) =>
      a.item.timestamp - b.item.timestamp ||
      (a.item.id < b.item.id ? -1 : a.item.id > b.item.id ? 1 : 0)
  );
}

/**
 * A price of bitcoin as the export writes it: `scaled / 10^decimals` units of `currency` for 1 BTC
 * (shownRate). An integer and its decimals, never a float: it is formatted at the display edge.
 */
export type ShownRate = { scaled: bigint; decimals: number; currency: string };

/** A price of bitcoin exactly: `numerator / denominator` units of its currency for 1 BTC. */
export type RateFraction = { numerator: bigint; denominator: bigint };

/** Decimals a price may take beyond its currency's: always enough (shownRate). */
const MAX_EXTRA_DECIMALS = 20;

/** `dividend / divisor` rounded half up, for a dividend at least 0 and a divisor above 0. */
function roundHalfUp(dividend: bigint, divisor: bigint): bigint {
  return (2n * dividend + divisor) / (2n * divisor);
}

const abs = (value: bigint): bigint => (value < 0n ? -value : value);

/**
 * The price `exact` written so that a reader who multiplies the line's BTC by it, rounded half up to
 * the minor unit, finds the line's amount again: with its currency's decimals (`digits`), and more
 * only when those do not make `minor` again, the fewest that do. `sats` and `minor` are the line's,
 * unsigned. Null without a price to tell: no sats, an amount of nothing. A sale's own price (its
 * amount over its sats) needs more decimals only above 1 BTC, at most 8 more; a price recorded (a
 * float's decimals, rateToFraction) only when the product falls near a half of the minor unit. With
 * as many decimals as the price has, the product is the line's amount itself: never null for a
 * price recorded.
 */
export function shownRate(
  sats: bigint,
  minor: bigint,
  digits: number,
  exact: RateFraction,
  currency: string
): ShownRate | null {
  if (sats <= 0n || minor <= 0n) return null;
  const minorScale = 10n ** BigInt(digits);
  for (let decimals = digits; decimals <= digits + MAX_EXTRA_DECIMALS; decimals++) {
    const scale = 10n ** BigInt(decimals);
    const scaled = roundHalfUp(exact.numerator * scale, exact.denominator);
    if (scaled > 0n && roundHalfUp(sats * scaled * minorScale, SATS_PER_BTC * scale) === minor) {
      return { scaled, decimals, currency };
    }
  }
  return null;
}

/** An amount of a line in a currency, unsigned: minor units of `digits` decimals. */
export type OwnAmount = { minor: bigint; digits: number; currency: string };

/**
 * The order's amount of the sale to Mt Pelerin a sending paid (`item.mtpSale`, sale-record.ts):
 * `dest_amount`, what the order wires before Mt Pelerin's transfer fee, in minor units of its
 * currency rounded down (never more than Mt Pelerin wires), unsigned. Null for any other line, and
 * for an amount past what a number holds or of nothing: such a sending is valued as any other.
 */
export function mtpSaleAmount(row: ExportRow): OwnAmount | null {
  const sale = row.item.mtpSale;
  if (row.kind !== "sent" || !sale || row.sats === 0n) return null;
  const { currency } = sale.received;
  const digits = currencyDigits(currency);
  const minor = decimalToMinor(sale.received.amount, digits, "down");
  return minor === null || minor <= 0 ? null : { minor: BigInt(minor), digits, currency };
}

/**
 * A line's own amount, unsigned, from the line alone (no rate read): a sale's amount typed (of a
 * sale accepted short, the share received: applyAcceptances), in the currency it was typed in, with
 * its decimals as recorded; a sending's sale to Mt Pelerin's order (mtpSaleAmount); else null.
 */
export function ownAmount(row: ExportRow): OwnAmount | null {
  const { fiat } = row.item;
  if (fiat !== null) {
    return { minor: abs(BigInt(fiat.minor)), digits: fiat.digits, currency: fiat.currency };
  }
  return mtpSaleAmount(row);
}

/**
 * A line's own price of bitcoin: its own amount (ownAmount) over its sats, in its currency, with
 * its decimals (shownRate). From the line alone, no rate read: null for a line without an own
 * amount.
 */
export function ownRate(row: ExportRow): ShownRate | null {
  const own = ownAmount(row);
  return own === null ? null : averageRate(abs(row.sats), own);
}

/** The price of bitcoin that makes `sats` worth `own` (shownRate); null for no sats. */
function averageRate(sats: bigint, own: OwnAmount): ShownRate | null {
  if (sats === 0n) return null;
  const exact = {
    numerator: own.minor * SATS_PER_BTC,
    denominator: sats * 10n ** BigInt(own.digits)
  };
  return shownRate(sats, own.minor, own.digits, exact, own.currency);
}

/**
 * A price recorded (a payment's rate, a float) as the export writes it for `sats` (unsigned): with
 * the decimals that make again their value at it, in its currency (satsToFiatMinor, shownRate).
 * Null for a value of nothing.
 */
export function recordedRate(sats: bigint, rate: PaymentRate): ShownRate | null {
  const digits = currencyDigits(rate.currency);
  const minor = satsToFiatMinor(sats, digits, rate.rate);
  // The float recorded read as its decimal digits, never computed with as a float.
  return shownRate(sats, minor, digits, rateToFraction(rate.rate), rate.currency);
}

/**
 * The price of bitcoin in the merchant's `currency` of a line whose value is in another (a sale
 * typed in euros in a shop in francs, a sale to Mt Pelerin wired in euros): the rate recorded at
 * its payment, in that currency (recordedRate), which converts its BTC; null for a value in
 * `currency` (its own price tells it) and without a rate recorded in `currency`.
 */
export function merchantRate(
  row: ExportRow,
  value: RowValue | null,
  currency: string
): ShownRate | null {
  if (!value || value.currency === currency || value.rate?.currency !== currency) return null;
  return recordedRate(abs(row.sats), value.rate);
}

/** What a line is worth in a currency (rowValue). */
export type RowValue = {
  /** Minor units of `currency`, signed as `sats`. */
  minor: bigint;
  /** ISO 4217, uppercase, and its decimals. */
  currency: string;
  digits: number;
  /**
   * A sending's fees, minor units of `currency`; null when none are told (rows.ts). A sale to Mt
   * Pelerin's: its transfer fee and its network fees at its own price (rowValue).
   */
  feeMinor: bigint | null;
  /**
   * Whether `minor` is the line's own amount (ownAmount: a sale's as it was typed, a sale to Mt
   * Pelerin's order's); else the line's sats at `rate`.
   */
  own: boolean;
  /** The rate recorded at the line's payment (its latest), null when none was. */
  rate: PaymentRate | null;
  /** A month of fees (`rate` null): the rate recorded at each of its transfers. */
  rates?: readonly PaymentRate[];
  /**
   * The price the line is valued at, as the export writes it (shownRate): its own (ownRate), a
   * month of fees' average, else `rate`'s; null without one to tell.
   */
  shown: ShownRate | null;
};

/**
 * The rate recorded at `row`'s payment (src/features/wallet/payment-rates.ts): its latest done,
 * the one the row is dated by (model.ts); null when none was recorded.
 */
export function rowRate(
  row: ExportRow,
  rates: ReadonlyMap<string, PaymentRate>
): PaymentRate | null {
  // A row copied from the v2 account: the v2 server's price of then (legacy-history.ts).
  if (row.item.imported) return row.item.imported.rate;
  let latest: WalletPayment | null = null;
  for (const payment of row.item.payments) {
    if (payment.status !== "completed") continue;
    if (!latest || payment.timestamp > latest.timestamp) latest = payment;
  }
  return (latest && rates.get(latest.id)) ?? null;
}

/**
 * `row`'s value (no CoinGecko for an export, a sale in its own currency): the sale's own amount, in
 * the currency it was typed in, at its own price (ownRate); a sending that paid a sale to Mt
 * Pelerin, its order's amount (mtpSaleAmount), negative, in the currency it wires, at its own
 * price, its fees in that currency its transfer fee and its network fees at that price (rounded
 * half up), whether a rate was recorded or not; else its sats at the rate recorded at its payment
 * (rowRate), in that rate's currency, rounded to the nearest minor unit (satsToFiatMinor, on
 * integers), at that rate; null without either (the line tells bitcoin only). Its fees at
 * the same rate. A month of fees received: its transfers' values together (feeReceiptsValue).
 */
export function rowValue(row: ExportRow, rates: ReadonlyMap<string, PaymentRate>): RowValue | null {
  if (row.item.source === "fees") {
    const { payments } = row.item;
    const value = feeReceiptsValue(payments, rates);
    return (
      value && {
        ...value,
        feeMinor: null,
        own: false,
        rate: null,
        rates: payments.flatMap(({ id }) => rates.get(id) ?? []),
        shown: averageRate(row.sats, value)
      }
    );
  }
  const rate = rowRate(row, rates);
  const { fiat, mtpSale } = row.item;
  if (fiat !== null) {
    return {
      minor: BigInt(fiat.minor),
      currency: fiat.currency,
      digits: fiat.digits,
      feeMinor:
        row.feeSats === null || row.sats === 0n
          ? null
          : roundHalfUp(row.feeSats * BigInt(fiat.minor), abs(row.sats)),
      own: true,
      rate,
      shown: ownRate(row)
    };
  }
  const sold = mtpSaleAmount(row);
  if (sold !== null && mtpSale) {
    // Mt Pelerin's transfer fee: minor units of its currency's digits of now (sale-record.ts), as
    // `sold`'s.
    const feeMinor =
      row.feeSats === null
        ? null
        : BigInt(mtpSale.transferFeeMinor) + roundHalfUp(row.feeSats * sold.minor, abs(row.sats));
    return {
      minor: -sold.minor,
      currency: sold.currency,
      digits: sold.digits,
      feeMinor,
      own: true,
      rate,
      shown: ownRate(row)
    };
  }
  if (rate === null) return null;
  const digits = currencyDigits(rate.currency);
  const negative = row.sats < 0n;
  const sats = abs(row.sats);
  const minor = satsToFiatMinor(sats, digits, rate.rate);
  return {
    minor: negative ? -minor : minor,
    currency: rate.currency,
    digits,
    feeMinor: row.feeSats === null ? null : satsToFiatMinor(row.feeSats, digits, rate.rate),
    own: false,
    rate,
    shown: recordedRate(sats, rate)
  };
}
