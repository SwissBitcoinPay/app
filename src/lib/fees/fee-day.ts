import { FEE_DAY_ANCHOR, FEE_SETTLE_DELAY_SECONDS } from "@/config/fees";

/*
 * The fees' days: fixed windows of 24 h from FEE_DAY_ANCHOR, day 0 the first. Unix seconds.
 */

const DAY_SECONDS = 86_400;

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
