import {
  dayCount,
  salesBuckets,
  salesDays,
  SALES_PERIODS,
  type SalesBuckets
} from "@/features/sales/period";
import { EXPORT_FIRST_DAY, timeRange, type DayRange } from "@/features/wallet/export/period";

/*
 * The periods of "Statistics" and the cells of its chart, in UTC (the tests' time zone); a day
 * whose clock changes is read through its local hours alone, as on any device.
 */

const CUSTOM: DayRange = { first: "2026-11-02", last: "2026-11-25" };
/** 8 January 2027 at 16:42. */
const TODAY = new Date(2027, 0, 8, 16, 42);

const at = (...[year, month, day, hour = 0]: [number, number, number, number?]) =>
  new Date(year, month - 1, day, hour).getTime() / 1000;

const daysOf = ({ cells }: SalesBuckets) => cells.map(({ first, last }) => [first, last]);

describe("the periods", () => {
  it("end today, across the start of a year", () => {
    expect(SALES_PERIODS.map((period) => salesDays(period, TODAY, CUSTOM))).toEqual([
      { first: "2027-01-08", last: "2027-01-08" },
      { first: "2027-01-02", last: "2027-01-08" },
      { first: "2026-12-10", last: "2027-01-08" },
      { first: "2026-10-11", last: "2027-01-08" },
      { first: "2026-01-09", last: "2027-01-08" },
      CUSTOM
    ]);
  });

  it("hold as many days as they say, a leap day included", () => {
    const today = new Date(2028, 2, 1);
    const counts = (["today", "last7", "last30", "last90", "last365"] as const).map((period) =>
      dayCount(salesDays(period, today, CUSTOM))
    );
    expect(counts).toEqual([1, 7, 30, 90, 365]);
    expect(salesDays("last7", today, CUSTOM).first).toBe("2028-02-24");
  });

  it("refuse days chosen that are not a period, whatever its length otherwise", () => {
    const custom = (first: string, last: string) => salesDays("custom", TODAY, { first, last });
    expect(custom("2026-11-25", "2026-11-02")).toBeNull();
    expect(custom("2026-11-02", "2027-01-09")).toBeNull();
    expect(custom("2009-01-02", "2026-11-02")).toBeNull();
    expect(custom("2026-02-30", "2026-11-02")).toBeNull();
    expect(custom(EXPORT_FIRST_DAY, "2027-01-08")).not.toBeNull();
  });
});

describe("the chart's cells", () => {
  it("are the 24 hours of a single day", () => {
    const buckets = salesBuckets({ first: "2027-01-08", last: "2027-01-08" });
    expect(buckets.unit).toBe("hour");
    expect(buckets.cells.map(({ hour }) => hour)).toEqual(Array.from({ length: 24 }, (_, i) => i));
    expect(buckets.bucketOf(at(2027, 1, 8))).toBe(0);
    expect(buckets.bucketOf(at(2027, 1, 8, 16) + 3599)).toBe(16);
    expect(buckets.bucketOf(at(2027, 1, 9) - 1)).toBe(23);
  });

  it("are days from 2 to 31 of them", () => {
    const week = salesBuckets(salesDays("last7", TODAY, CUSTOM));
    expect(week.unit).toBe("day");
    expect(daysOf(week)[0]).toEqual(["2027-01-02", "2027-01-02"]);
    expect(week.cells).toHaveLength(7);
    expect(week.bucketOf(at(2027, 1, 3) - 1)).toBe(0);
    expect(week.bucketOf(at(2027, 1, 3))).toBe(1);
    expect(salesBuckets({ first: "2026-12-01", last: "2026-12-31" }).cells).toHaveLength(31);
  });

  it("are weeks from Monday to Sunday up to 92 days, cut at the period's ends", () => {
    expect(salesBuckets({ first: "2026-12-01", last: "2027-01-01" }).unit).toBe("week");
    // 11 October 2026 is a Sunday: a first week of one day; 8 January 2027 a Friday.
    const weeks = salesBuckets(salesDays("last90", TODAY, CUSTOM));
    expect(weeks.unit).toBe("week");
    expect(daysOf(weeks).slice(0, 2)).toEqual([
      ["2026-10-11", "2026-10-11"],
      ["2026-10-12", "2026-10-18"]
    ]);
    expect(daysOf(weeks).at(-1)).toEqual(["2027-01-04", "2027-01-08"]);
    expect(weeks.bucketOf(at(2026, 10, 12))).toBe(1);
  });

  it("are calendar months up to two years, cut at the period's ends", () => {
    const months = salesBuckets(salesDays("last365", TODAY, CUSTOM));
    expect(months.unit).toBe("month");
    expect(months.cells).toHaveLength(13);
    expect(daysOf(months)[0]).toEqual(["2026-01-09", "2026-01-31"]);
    expect(daysOf(months)[1]).toEqual(["2026-02-01", "2026-02-28"]);
    expect(daysOf(months).at(-1)).toEqual(["2027-01-01", "2027-01-08"]);
    expect(salesBuckets({ first: "2024-01-01", last: "2025-12-31" }).unit).toBe("month");
  });

  it("are years past that", () => {
    const years = salesBuckets({ first: "2023-06-15", last: "2027-01-08" });
    expect(years.unit).toBe("year");
    expect(daysOf(years)).toEqual([
      ["2023-06-15", "2023-12-31"],
      ["2024-01-01", "2024-12-31"],
      ["2025-01-01", "2025-12-31"],
      ["2026-01-01", "2026-12-31"],
      ["2027-01-01", "2027-01-08"]
    ]);
  });

  it.each([
    ["2027-01-08", "2027-01-08"],
    ["2026-10-20", "2026-10-31"],
    ["2026-10-11", "2027-01-08"],
    ["2026-01-09", "2027-01-08"],
    ["2020-02-29", "2027-01-08"]
  ])("hold every moment of %s to %s once, in order", (first, last) => {
    const days = { first, last };
    const { start, end } = timeRange(days);
    const { cells, bucketOf } = salesBuckets(days);
    expect(bucketOf(start)).toBe(0);
    expect(bucketOf(end)).toBe(cells.length - 1);
    cells.forEach((cell, index) => {
      if (cell.hour !== null) return;
      const range = timeRange(cell);
      expect([bucketOf(range.start), bucketOf(range.end)]).toEqual([index, index]);
    });
  });
});
