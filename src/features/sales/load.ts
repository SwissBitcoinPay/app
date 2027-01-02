import { ACTIVITY_LOOKBACK_SECONDS } from "@/features/activity/load";
import type { Fiat } from "@/features/activity/model";
import type { ExportSources } from "@/features/activity/useActivity";
import { loadPeriodItems } from "@/features/wallet/export/load";
import type { TimeRange } from "@/features/wallet/export/period";
import { exportRows, ownAmount, rowRate, type ExportRow } from "@/features/wallet/export/rows";
import { ratesOf } from "@/features/wallet/export/run";
import { satsToFiatMinor } from "@/features/wallet/model";
import { currencyDigits } from "@/lib/terminal/amount";

/*
 * Reads what "Statistics" adds up over a period: the sales "Export" lists (its lines "Paid",
 * src/features/wallet/export/rows.ts), by the same reads and with the same guarantee (never a
 * partial total: ExportError), each with its value in the merchant's currency, and apart the sales
 * paid by bank card, whose money is in Stripe.
 */

/**
 * How far back the sales paid by bank card are known: the devices' records alone tell them, read
 * over ACTIVITY_LOOKBACK_SECONDS. Half a day less, as those were read a little before the sales: 30
 * days hold within it, an hour added by a change of time included.
 */
export const CARD_KNOWN_SECONDS = ACTIVITY_LOOKBACK_SECONDS - 12 * 3600;

/** An amount of the merchant's currency: minor units and their digits. */
export type MinorAmount = { minor: bigint; digits: number };

/** A sale paid in bitcoin; `value` in the merchant's currency, null when it is not known. */
export type Sale = { row: ExportRow; value: MinorAmount | null };

export type Sales = {
  /** The oldest first. */
  sales: Sale[];
  /**
   * The amounts of the sales paid by bank card; null when they are not known over the whole period
   * (CARD_KNOWN_SECONDS), never "none".
   */
  cardSales: Fiat[] | null;
  /** Unix seconds: when they were read. */
  readAt: number;
};

/** The amount of `row` typed in `currency`, null when it was typed in another or in sats. */
function typedIn(row: ExportRow, currency: string): MinorAmount | null {
  const own = ownAmount(row);
  return own?.currency === currency ? { minor: own.minor, digits: own.digits } : null;
}

/**
 * The sales of `range`, each valued in `currency` at its own amount, else at the rate recorded at
 * its payment in that currency (read only when a sale needs one), never at today's nor through
 * another currency. Rejects as "Export" does: ExportError "unread" or "receiving", the wallet's
 * errors, TeamError "noAccount".
 */
export async function loadSales(
  range: TimeRange,
  sources: ExportSources,
  currency: string,
  now: number
): Promise<Sales> {
  const items = await loadPeriodItems(range, sources, now, { fees: false, bankCards: true });
  const rows = exportRows(items, range).filter(({ kind }) => kind === "paid");
  const rates = await ratesOf(rows.filter((row) => typedIn(row, currency) === null));
  const digits = currencyDigits(currency);
  const sales = rows.map((row): Sale => {
    const typed = typedIn(row, currency);
    if (typed) return { row, value: typed };
    const rate = rowRate(row, rates);
    return {
      row,
      value:
        rate?.currency === currency
          ? { minor: satsToFiatMinor(row.sats, digits, rate.rate), digits }
          : null
    };
  });
  const cardSales =
    range.start < now - CARD_KNOWN_SECONDS
      ? null
      : items.flatMap(({ bankCard, state, fiat, timestamp }) =>
          bankCard && state === null && fiat && timestamp >= range.start && timestamp <= range.end
            ? [fiat]
            : []
        );
  return { sales, cardSales, readAt: now };
}
