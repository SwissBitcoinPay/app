import type { TFunction } from "i18next";

import { dateOf } from "@/features/invoices/invoices";
import { dueDateLabel } from "@/features/invoices/format";
import type { AmountUnit } from "@/features/settings/amount-unit-format";
import type { DayRange } from "@/features/wallet/export/period";
import { formatSignedFiat } from "@/features/wallet/model";
import { currencyParts, type CurrencyParts } from "@/lib/locale/currency";
import { formatDate, withYear } from "@/lib/locale/date";
import { formatInteger } from "@/lib/locale/format";
import { SATS_CURRENCY } from "@/lib/sats";

import type { BucketUnit, SalesBucket } from "./period";

/** An amount of the summary (`unit`) in the pieces a figure is drawn with (currencyParts). */
export function amountParts(
  amount: bigint,
  unit: AmountUnit,
  { currency, digits }: { currency: string; digits: number },
  languageTag: string
): CurrencyParts {
  return unit === "sats"
    ? currencyParts(formatInteger(amount, languageTag), SATS_CURRENCY, languageTag)
    : currencyParts(formatSignedFiat(amount, digits, languageTag, ""), currency, languageTag);
}

/** The pieces as one text: "595.40 CHF". */
export const partsText = ({ sign, before, figure, after }: CurrencyParts): string =>
  `${sign}${before}${figure}${after}`;

/** "12 sales". */
export function salesCount(t: TFunction, count: number, languageTag: string): string {
  return t("sales.sales", { count, formatted: formatInteger(count, languageTag) });
}

/** The days of a period: "08.01.2027", "02.01.2027 – 08.01.2027". */
export function daysText(t: TFunction, { first, last }: DayRange, languageTag: string): string {
  const day = (value: string) => dueDateLabel(value, languageTag, "numeric");
  return first === last
    ? day(first)
    : t("walletExport.days", { first: day(first), last: day(last) });
}

/** `hour` o'clock on `day`: "9 h", "2 PM"; no leading zero, which some locales write ("09 h"). */
function hourText(day: string, hour: number, languageTag: string): string {
  const date = dateOf(day);
  return formatDate(
    new Date(date.getFullYear(), date.getMonth(), date.getDate(), hour),
    languageTag,
    { hour: "numeric" }
  ).replace(/^0(?=\d)/, "");
}

/** What a cell writes under the chart: its hour, its first day, its month or its year. */
export function axisText(cell: SalesBucket, unit: BucketUnit, languageTag: string): string {
  if (cell.hour !== null) return hourText(cell.first, cell.hour, languageTag);
  const options: Intl.DateTimeFormatOptions =
    unit === "year"
      ? { year: "numeric" }
      : unit === "month"
        ? { month: "short" }
        : { day: "numeric", month: "short" };
  return formatDate(dateOf(cell.first), languageTag, options);
}

/**
 * What a cell covers, in full: "14 h – 15 h", "mercredi 23 décembre", "novembre 2026", "2026", else
 * its days ("du 2 novembre au 8 novembre": a week, a month or a year cut by the period).
 */
export function cellText(
  t: TFunction,
  cell: SalesBucket,
  unit: BucketUnit,
  languageTag: string
): string {
  if (cell.hour !== null) {
    return t("walletExport.days", {
      first: hourText(cell.first, cell.hour, languageTag),
      last: hourText(cell.first, cell.hour + 1, languageTag)
    });
  }
  const first = dateOf(cell.first);
  const last = dateOf(cell.last);
  if (cell.first === cell.last) {
    return formatDate(
      first,
      languageTag,
      withYear({ weekday: "long", day: "numeric", month: "long" }, first)
    );
  }
  const afterLast = new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1);
  const wholeMonths = first.getDate() === 1 && afterLast.getDate() === 1;
  if (unit === "month" && wholeMonths) {
    return formatDate(first, languageTag, { month: "long", year: "numeric" });
  }
  if (unit === "year" && wholeMonths && first.getMonth() === 0 && afterLast.getMonth() === 0) {
    return formatDate(first, languageTag, { year: "numeric" });
  }
  const day = (date: Date) =>
    formatDate(date, languageTag, withYear({ day: "numeric", month: "long" }, last));
  return t("sales.span", { first: day(first), last: day(last) });
}

/** When the sales were read: "16:42", with its day when it is not `now`'s. */
export function readTime(
  readAt: number,
  now: Date,
  languageTag: string
): { day: string | null; time: string } {
  const date = new Date(readAt * 1000);
  return {
    day:
      date.toDateString() === now.toDateString()
        ? null
        : formatDate(date, languageTag, { day: "2-digit", month: "2-digit", year: "numeric" }),
    time: formatDate(date, languageTag, { hour: "2-digit", minute: "2-digit" })
  };
}
