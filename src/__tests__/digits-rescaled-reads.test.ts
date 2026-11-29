import { sortMinor } from "@/features/activity/format";
import { ownUnitPrice } from "@/features/invoices/form";

/*
 * Amounts recorded with other digits than their currency's now (another platform's, or before
 * checkout-spec 1.1.0 gave HUF 0): the activity table sorts them at one scale, and an invoice line
 * takes an article's price in the same currency without a rate, rounded up, never below it.
 */

describe("sortMinor", () => {
  it("puts amounts of 0 and 2 digits on one scale, exactly", () => {
    expect(sortMinor({ minor: 1500n, digits: 0 })).toBe(150_000_000_000n);
    expect(sortMinor({ minor: 150_037n, digits: 2 })).toBe(150_037_000_000n);
    const ordered = [
      { minor: 1501n, digits: 0 },
      { minor: 150_037n, digits: 2 },
      { minor: 1500n, digits: 0 }
    ]
      .map((value) => sortMinor(value)!)
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    expect(ordered).toEqual([150_000_000_000n, 150_037_000_000n, 150_100_000_000n]);
  });

  it("keeps 8 digits as they are", () => {
    expect(sortMinor({ minor: 12_345_678n, digits: 8 })).toBe(12_345_678n);
  });

  it("gives no scale to more than 8 digits: such a row sorts last", () => {
    expect(sortMinor({ minor: 1n, digits: 9 })).toBeNull();
  });
});

describe("ownUnitPrice", () => {
  const HUF = { code: "HUF", digits: 0 };

  it("takes the price as it is in the same currency and digits", () => {
    expect(ownUnitPrice({ minor: 1500, digits: 0, currency: "HUF" }, HUF)).toBe(1500);
  });

  it("rounds a price recorded with more digits up, never below it", () => {
    expect(ownUnitPrice({ minor: 150_000, digits: 2, currency: "HUF" }, HUF)).toBe(1500);
    expect(ownUnitPrice({ minor: 150_001, digits: 2, currency: "HUF" }, HUF)).toBe(1501);
    expect(ownUnitPrice({ minor: 150_050, digits: 2, currency: "HUF" }, HUF)).toBe(1501);
  });

  it("rescales a price recorded with fewer digits up, exactly", () => {
    expect(
      ownUnitPrice({ minor: 10, digits: 0, currency: "RSD" }, { code: "RSD", digits: 2 })
    ).toBe(1000);
  });

  it("asks for a conversion in another currency", () => {
    expect(ownUnitPrice({ minor: 1500, digits: 2, currency: "CHF" }, HUF)).toBe("convert");
  });

  it("refuses a price beyond what a JSON number holds exactly", () => {
    expect(
      ownUnitPrice(
        { minor: Number.MAX_SAFE_INTEGER, digits: 0, currency: "HUF" },
        { code: "HUF", digits: 2 }
      )
    ).toBeNull();
  });
});
