/*
 * When the fees start (src/config/fees.ts), by the build's variant: the staging app tries them
 * before the production's date, which nothing else may move.
 */

/**
 * `account` and `card`: when each one's receipts start to pay, in a build of `appVariant`; `closed`:
 * the end of the last month to send at each of `times`.
 */
function startsIn(appVariant: string | undefined, times: readonly string[] = []) {
  let starts!: { account: string; card: string; closed: string[] };
  jest.isolateModules(() => {
    jest.doMock("expo-constants", () => ({
      __esModule: true,
      default: { expoConfig: { extra: { appVariant } } }
    }));
    /* eslint-disable @typescript-eslint/no-require-imports -- a new copy for each variant */
    const { FEE_TERMS } = require("@/config/fees") as typeof import("@/config/fees");
    const { feeDayEnd, feeDayStart, lastClosedFeeMonthDay } =
      require("@/lib/fees/fee-day") as typeof import("@/lib/fees/fee-day");
    /* eslint-enable @typescript-eslint/no-require-imports */
    const start = ({ firstDay }: { firstDay: number }) =>
      new Date(feeDayStart(firstDay) * 1000).toISOString();
    const closed = times.map((time) =>
      new Date(feeDayEnd(lastClosedFeeMonthDay(Date.parse(time) / 1000)) * 1000).toISOString()
    );
    starts = { account: start(FEE_TERMS.account), card: start(FEE_TERMS.card), closed };
  });
  return starts;
}

describe("the fees' start", () => {
  it.each(["production", "preview", "Staging", undefined])(
    "is 1 January 2027 in Zurich, 1 February for the cards (variant %s)",
    (variant) => {
      expect(startsIn(variant)).toMatchObject({
        account: "2026-12-31T23:00:00.000Z",
        card: "2027-01-31T23:00:00.000Z"
      });
    }
  );

  it("is before any Spark wallet in staging, the cards' too", () => {
    expect(startsIn("staging")).toMatchObject({
      account: "2024-12-31T23:00:00.000Z",
      card: "2024-12-31T23:00:00.000Z"
    });
  });

  it("is a month's in staging too, whose months end as the production's", () => {
    const times = ["2025-02-28T23:59:59Z", "2025-03-01T00:00:00Z", "2027-03-15T12:00:00Z"];
    expect(startsIn("staging", times).closed).toEqual([
      "2025-01-31T23:00:00.000Z",
      "2025-02-28T23:00:00.000Z",
      "2027-02-28T23:00:00.000Z"
    ]);
    expect(startsIn("production", times.slice(2)).closed).toEqual(["2027-02-28T23:00:00.000Z"]);
  });
});
