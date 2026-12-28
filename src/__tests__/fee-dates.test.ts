/*
 * When the fees start (src/config/fees.ts), by the build's variant: the staging app tries them
 * before the production's date, which nothing else may move.
 */

/** `account` and `card`: when each one's receipts start to pay, in a build of `appVariant`. */
function startsIn(appVariant: string | undefined) {
  let starts!: { account: string; card: string };
  jest.isolateModules(() => {
    jest.doMock("expo-constants", () => ({
      __esModule: true,
      default: { expoConfig: { extra: { appVariant } } }
    }));
    /* eslint-disable @typescript-eslint/no-require-imports -- a new copy for each variant */
    const { FEE_TERMS } = require("@/config/fees") as typeof import("@/config/fees");
    const { feeDayStart } = require("@/lib/fees/fee-day") as typeof import("@/lib/fees/fee-day");
    /* eslint-enable @typescript-eslint/no-require-imports */
    const start = ({ firstDay }: { firstDay: number }) =>
      new Date(feeDayStart(firstDay) * 1000).toISOString();
    starts = { account: start(FEE_TERMS.account), card: start(FEE_TERMS.card) };
  });
  return starts;
}

describe("the fees' start", () => {
  it.each(["production", "preview", "Staging", undefined])(
    "is 1 January 2027 in Zurich, 1 February for the cards (variant %s)",
    (variant) => {
      expect(startsIn(variant)).toEqual({
        account: "2026-12-31T23:00:00.000Z",
        card: "2027-01-31T23:00:00.000Z"
      });
    }
  );

  it("is before any Spark wallet in staging, the cards' too", () => {
    expect(startsIn("staging")).toEqual({
      account: "2024-12-31T23:00:00.000Z",
      card: "2024-12-31T23:00:00.000Z"
    });
  });
});
