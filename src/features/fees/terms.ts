import { FEE_TERMS } from "@/config/fees";
import { feeDayStart } from "@/lib/fees/fee-day";
import { formatDate } from "@/lib/locale/date";
import { formatPercent } from "@/lib/locale/format";

/*
 * sattle.me's fees as the app announces them: their rates and dates are those it takes them by
 * (FEE_TERMS).
 */

type Subject = keyof typeof FEE_TERMS;

/** "1%", in the device's locale: what the receipts of the account's wallet or of a card's pay. */
export function feeRateText(subject: Subject, languageTag: string): string {
  return formatPercent(Number(FEE_TERMS[subject].basisPoints) / 100, languageTag);
}

/** Whether they pay at `now` (Unix ms), or not yet. */
export function feeStarted(subject: Subject, now: number = Date.now()): boolean {
  return now >= feeDayStart(FEE_TERMS[subject].firstDay) * 1000;
}

/**
 * The day in Zurich of `seconds`, a midnight there in winter (UTC+1), as it is written: its noon in
 * the device's own time zone, which formatDate writes in.
 */
function zurichDayText(seconds: number, languageTag: string): string {
  const day = new Date((seconds + 3600) * 1000);
  return formatDate(
    new Date(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), 12),
    languageTag,
    { day: "numeric", month: "long", year: "numeric" }
  );
}

/** "1 January 2027": the first day they pay. */
export function feeStartText(subject: Subject, languageTag: string): string {
  return zurichDayText(feeDayStart(FEE_TERMS[subject].firstDay), languageTag);
}

/** "31 December 2026": the last day they pay nothing. */
export function feeFreeUntilText(subject: Subject, languageTag: string): string {
  return zurichDayText(feeDayStart(FEE_TERMS[subject].firstDay - 1), languageTag);
}
