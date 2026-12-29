import { FEE_DAY_ANCHOR, FEE_SETTLE_DELAY_SECONDS } from "@/config/fees";

/*
 * The fees' days: fixed windows of 24 h from FEE_DAY_ANCHOR, day 0 the first. Unix seconds. Their
 * months: the calendar's at the anchor's fixed offset, whole days, the same on every device.
 */

const DAY_SECONDS = 86_400;

/** The anchor is a midnight one hour ahead of UTC (Zurich's winter time), kept all year. */
const ANCHOR_OFFSET_SECONDS = 3600;

/** The day of `timestamp`, negative before the fees' start. */
export function feeDayOf(timestamp: number): number {
  return Math.floor((timestamp - FEE_DAY_ANCHOR) / DAY_SECONDS);
}

/** When `day` starts (included). */
export function feeDayStart(day: number): number {
  return FEE_DAY_ANCHOR + day * DAY_SECONDS;
}

/** When `day` ends (excluded: the next one's start). */
export function feeDayEnd(day: number): number {
  return feeDayStart(day + 1);
}

/** The last day over for FEE_SETTLE_DELAY_SECONDS at `now`, -1 or less before the first. */
export function lastClosedFeeDay(now: number): number {
  return feeDayOf(now - FEE_SETTLE_DELAY_SECONDS) - 1;
}

/** The first day of the month `day` is in. */
export function feeMonthStartDay(day: number): number {
  return day + 1 - new Date((feeDayStart(day) + ANCHOR_OFFSET_SECONDS) * 1000).getUTCDate();
}

/** The last day of the last month over for FEE_SETTLE_DELAY_SECONDS at `now`, -1 in the first. */
export function lastClosedFeeMonthDay(now: number): number {
  return feeMonthStartDay(feeDayOf(now - FEE_SETTLE_DELAY_SECONDS)) - 1;
}
