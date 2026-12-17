import currencyTable from "@/config/currencies.json";
import {
  STRIPE_COUNTRY_CURRENCIES,
  stripeAmountMultiple,
  stripeCurrencyDigits
} from "@/config/tap-to-pay";
import { SATS_CURRENCY } from "@/lib/sats";
import { stripeAmountOf } from "@/lib/tap-to-pay/terminal";

// docs.stripe.com/currencies: its zero-decimal list, its special cases, its three-decimal list.
const ZERO_DECIMAL = [
  "BIF",
  "CLP",
  "DJF",
  "GNF",
  "JPY",
  "KMF",
  "KRW",
  "MGA",
  "PYG",
  "RWF",
  "VND",
  "VUV",
  "XAF",
  "XOF",
  "XPF"
];
const WHOLE_IN_HUNDREDTHS = ["ISK", "UGX"];
const THREE_DECIMAL = ["BHD", "JOD", "KWD", "OMR", "TND"];

describe("Stripe's amounts by currency", () => {
  it("are whole units for every zero-decimal currency, the table's or not", () => {
    for (const currency of ZERO_DECIMAL) {
      expect(stripeCurrencyDigits(currency)).toBe(0);
      expect(stripeAmountMultiple(currency)).toBe(1);
    }
    // A country absent from the table keeps the sale's currency: 15 000 won is 15000, not 1500000.
    expect(stripeAmountOf(15000, 0, "KRW")).toBe(15000);
    expect(stripeAmountOf(2500, 0, "XOF")).toBe(2500);
    // An amount recorded with two digits: exactly whole units, or refused, never rounded.
    expect(stripeAmountOf(150000, 2, "MGA")).toBe(1500);
    expect(stripeAmountOf(150050, 2, "MGA")).toBeNull();
  });

  it("are whole units written with two decimals for ISK and UGX", () => {
    for (const currency of WHOLE_IN_HUNDREDTHS) {
      expect(stripeCurrencyDigits(currency)).toBe(2);
      expect(stripeAmountMultiple(currency)).toBe(100);
    }
    // 5 krónur is 500.
    expect(stripeAmountOf(5, 0, "ISK")).toBe(500);
    expect(stripeAmountOf(1200, 0, "UGX")).toBe(120000);
    // A fraction of a króna: refused.
    expect(stripeAmountOf(150, 2, "ISK")).toBeNull();
  });

  it("have three decimals, the last one 0, for the three-decimal currencies", () => {
    for (const currency of THREE_DECIMAL) {
      expect(stripeCurrencyDigits(currency)).toBe(3);
      expect(stripeAmountMultiple(currency)).toBe(10);
    }
    expect(stripeAmountOf(5120, 3, "KWD")).toBe(5120);
    expect(stripeAmountOf(512, 2, "KWD")).toBe(5120);
    // Never rounded: refused.
    expect(stripeAmountOf(5124, 3, "KWD")).toBeNull();
  });

  it("have two decimals for every other currency, the forint and the Taiwan dollar included", () => {
    for (const currency of ["CHF", "EUR", "USD", "THB", "BRL", "HUF", "TWD", "IDR", "COP"]) {
      expect(stripeCurrencyDigits(currency)).toBe(2);
      expect(stripeAmountMultiple(currency)).toBe(1);
    }
    expect(stripeAmountOf(1500, 0, "TWD")).toBe(150000);
  });

  it("have two decimals, the yen none, for the currencies of the countries' table", () => {
    for (const currency of new Set(Object.values(STRIPE_COUNTRY_CURRENCIES))) {
      expect(stripeCurrencyDigits(currency)).toBe(currency === "JPY" ? 0 : 2);
      expect(stripeAmountMultiple(currency)).toBe(1);
    }
  });

  it("are known for every currency Stripe lists, all of them in the app's table", () => {
    for (const currency of [...ZERO_DECIMAL, ...WHOLE_IN_HUNDREDTHS, ...THREE_DECIMAL]) {
      expect(Object.keys(currencyTable.currencies)).toContain(currency);
    }
  });

  it("are not written in a code of no currency the app knows", () => {
    for (const code of ["XYZ", "jpy", "", SATS_CURRENCY, "toString", "__proto__"]) {
      expect(stripeAmountMultiple(code)).toBeNull();
    }
    expect(stripeAmountOf(1500, 2, "XYZ")).toBeNull();
  });
});
