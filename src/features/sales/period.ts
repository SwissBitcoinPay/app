import { calendarDate, dateOf } from "@/features/invoices/invoices";
import { periodDays, type DayRange } from "@/features/wallet/export/period";

/*
 * The periods of "Statistics" and the cells of its chart: calendar days of the device's time zone,
 * as "Export"'s (src/features/wallet/export/period.ts), each period ending today but for the days
 * chosen.
 */

export const SALES_PERIODS = ["today", "last7", "last30", "last90", "last365", "custom"] as const;

export type SalesPeriod = (typeof SALES_PERIODS)[number];

/** How many days each period holds, today included. */
const PERIOD_DAYS = { today: 1, last7: 7, last30: 30, last90: 90, last365: 365 } as const;

/**
 * The days of `period` seen on `today`: today and the days before it, or `custom`'s for "Specific
 * dates". Null when those are not a period (periodDays), the only ones that may not be.
 */
export function salesDays(
  period: Exclude<SalesPeriod, "custom">,
  today: Date,
  custom: DayRange
): DayRange;
export function salesDays(period: SalesPeriod, today: Date, custom: DayRange): DayRange | null;
export function salesDays(period: SalesPeriod, today: Date, custom: DayRange): DayRange | null {
  if (period === "custom") return periodDays("custom", today, custom);
  const first = new Date(
    today.getFullYear(),
    today.getMonth(),
    today.getDate() - PERIOD_DAYS[period] + 1
  );
  return { first: calendarDate(first), last: calendarDate(today) };
}

/** What a cell of the chart covers, by its period's length (salesBuckets). */
export type BucketUnit = "hour" | "day" | "week" | "month" | "year";

/** The longest periods, in days, drawn by day, by week and by month; by year past them. */
const MAX_DAY_CELLS = 31;
const MAX_WEEK_DAYS = 92;
const MAX_MONTH_DAYS = 731;

/** A cell of the chart: its days, both included, and its hour (0 to 23) within a single day. */
export type SalesBucket = DayRange & { hour: number | null };

export type SalesBuckets = {
  unit: BucketUnit;
  /** The oldest first; the first and the last cut to the period's days. */
  cells: SalesBucket[];
  /** The index of the cell that holds `timestamp` (Unix seconds), a moment of the period. */
  bucketOf: (timestamp: number) => number;
};

/** How many calendar days `days` holds, whatever their hours (a day of 23 or 25 is one). */
export function dayCount({ first, last }: DayRange): number {
  return (Date.parse(last) - Date.parse(first)) / 86_400_000 + 1;
}

function unitOf(count: number): BucketUnit {
  if (count === 1) return "hour";
  if (count <= MAX_DAY_CELLS) return "day";
  if (count <= MAX_WEEK_DAYS) return "week";
  return count <= MAX_MONTH_DAYS ? "month" : "year";
}

/** The first day of the cell after the one that holds `day`; weeks start on Monday. */
function nextStart(day: Date, unit: Exclude<BucketUnit, "hour">): Date {
  const year = day.getFullYear();
  const month = day.getMonth();
  const date = day.getDate();
  switch (unit) {
    case "day":
      return new Date(year, month, date + 1);
    case "week":
      return new Date(year, month, date + 7 - ((day.getDay() + 6) % 7));
    case "month":
      return new Date(year, month + 1, 1);
    case "year":
      return new Date(year + 1, 0, 1);
  }
}

/**
 * The cells of the chart over `days`: the 24 hours of a single day (by the clock: a day of 23 or 25
 * hours has 24 cells), else days, weeks, months or years.
 */
export function salesBuckets(days: DayRange): SalesBuckets {
  const unit = unitOf(dayCount(days));
  if (unit === "hour") {
    return {
      unit,
      cells: Array.from({ length: 24 }, (_, hour) => ({ ...days, hour })),
      bucketOf: (timestamp) => new Date(timestamp * 1000).getHours()
    };
  }
  const cells: SalesBucket[] = [];
  const starts: number[] = [];
  const end = dateOf(days.last);
  for (let start = dateOf(days.first); start <= end;) {
    const next = nextStart(start, unit);
    const last = new Date(next.getFullYear(), next.getMonth(), next.getDate() - 1);
    starts.push(start.getTime() / 1000);
    cells.push({
      first: calendarDate(start),
      last: calendarDate(last < end ? last : end),
      hour: null
    });
    start = next;
  }
  return {
    unit,
    cells,
    bucketOf: (timestamp) => {
      let index = starts.length - 1;
      while (index > 0 && starts[index]! > timestamp) index--;
      return index;
    }
  };
}
