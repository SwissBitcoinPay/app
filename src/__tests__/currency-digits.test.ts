import { bytesToHex } from "@noble/hashes/utils.js";
import { sha256 } from "@noble/hashes/sha2.js";

import currencyTable from "@/config/currencies.json";
import { SELL_CURRENCIES } from "@/config/mtpelerin";
import { PAYOUT_CURRENCIES } from "@/config/payout-currencies";
import { currencyDigits, rescaleMinor, rescaleMinorUp, sumMinor } from "@/lib/terminal/amount";

/*
 * The decimals of every currency come from checkout-spec's table (sattleme/checkout-spec 1.1.0,
 * `currencies.json`: CLDR 49's digits), the same on every platform: never from `Intl`, whose data
 * differs between platforms and versions (CLDR 47 gives 2 for COP, HUF and IDR, 0 for RSD; CLDR 48
 * 0 for PKR).
 */

// Node's types are not loaded (tsconfig `types` only lists jest): only what this test needs.
declare const __dirname: string;
const fs = jest.requireActual<{ readFileSync(path: string): Uint8Array }>("fs");
const { join } = jest.requireActual<{ join(...segments: string[]): string }>("path");

/** `currencies.json`'s SHA-256 in checkout-spec's manifest.json (1.1.0). */
const SPEC_HASH = "3c1f83a72d854b9e071a9659233be26cd42ac3137c93734db39ebb2d2ceaa510";

it("is checkout-spec's currencies.json, byte for byte", () => {
  const bytes = fs.readFileSync(join(__dirname, "..", "config", "currencies.json"));
  expect(bytesToHex(sha256(bytes))).toBe(SPEC_HASH);
});

it("names every currency the app offers", () => {
  for (const code of [...PAYOUT_CURRENCIES, ...SELL_CURRENCIES]) {
    expect(Object.keys(currencyTable.currencies)).toContain(code);
  }
});

it("gives the table's decimals, whatever the platform's Intl says", () => {
  const original = Intl.NumberFormat;
  // A platform that says 0 for every currency, as CLDR 48 does for PKR.
  const lying = function (this: unknown, ...args: ConstructorParameters<typeof Intl.NumberFormat>) {
    const format = new original(...args);
    return Object.assign(Object.create(format), {
      resolvedOptions: () => ({ ...format.resolvedOptions(), maximumFractionDigits: 0 })
    });
  } as unknown as typeof Intl.NumberFormat;
  Intl.NumberFormat = lying;
  try {
    for (const [code, digits] of Object.entries(currencyTable.currencies)) {
      expect([code, currencyDigits(code)]).toEqual([code, digits]);
    }
  } finally {
    Intl.NumberFormat = original;
  }
});

it("knows the decimals where platforms disagree", () => {
  // The table, CLDR 48 and 49 (Chrome 156, Node 22.23): 0; CLDR 47, Hermes on iOS, ISO 4217: 2.
  for (const code of ["HUF", "COP", "IDR"]) expect(currencyDigits(code)).toBe(0);
  // The table, CLDR 47 and 49, Hermes on iOS: 2; CLDR 48: 0.
  expect(currencyDigits("PKR")).toBe(2);
  // The table, CLDR 48.1 and 49, Hermes on iOS: 2; CLDR 47 and Chrome 156: 0.
  expect(currencyDigits("RSD")).toBe(2);
  // Hermes on iOS: 3 (ISO 4217); the table: 0.
  expect(currencyDigits("IQD")).toBe(0);
  expect(currencyDigits("CHF")).toBe(2);
  expect(currencyDigits("JPY")).toBe(0);
  expect(currencyDigits("BHD")).toBe(3);
});

it("gives 2 for a code the table does not name, never an inherited property", () => {
  for (const code of ["XXX", "BTC", "chf", "", "constructor", "__proto__", "toString"]) {
    expect(currencyDigits(code)).toBe(2);
  }
});

describe("rescaleMinor", () => {
  it("writes an amount with more decimals, exactly", () => {
    expect(rescaleMinor(1500n, 0, 2)).toBe(150_000n);
    expect(rescaleMinor(-7n, 0, 3)).toBe(-7000n);
    expect(rescaleMinor(2450n, 2, 2)).toBe(2450n);
    expect(rescaleMinor(9_007_199_254_740_991n, 0, 4)).toBe(90_071_992_547_409_910_000n);
  });

  it("writes it with fewer decimals only when no digit is lost, never rounded", () => {
    expect(rescaleMinor(150_000n, 2, 0)).toBe(1500n);
    expect(rescaleMinor(-2500n, 2, 0)).toBe(-25n);
    expect(rescaleMinor(0n, 2, 0)).toBe(0n);
    expect(rescaleMinor(150n, 2, 0)).toBeNull();
    expect(rescaleMinor(-1n, 3, 2)).toBeNull();
  });
});

describe("rescaleMinorUp", () => {
  it("writes a price with more decimals, exactly", () => {
    expect(rescaleMinorUp(1500n, 0, 2)).toBe(150_000n);
    expect(rescaleMinorUp(2450n, 2, 2)).toBe(2450n);
  });

  it("rounds a price up when it has fewer, never below it", () => {
    expect(rescaleMinorUp(150_000n, 2, 0)).toBe(1500n);
    expect(rescaleMinorUp(150_050n, 2, 0)).toBe(1501n);
    expect(rescaleMinorUp(150_001n, 2, 0)).toBe(1501n);
    expect(rescaleMinorUp(1n, 2, 0)).toBe(1n);
    expect(rescaleMinorUp(0n, 2, 0)).toBe(0n);
  });
});

describe("sumMinor", () => {
  it("adds amounts recorded with other decimals exactly, with the most among them", () => {
    expect(
      sumMinor([
        { minor: 150_037n, digits: 2 },
        { minor: 1500n, digits: 0 }
      ])
    ).toEqual({ minor: 300_037n, digits: 2 });
    expect(
      sumMinor(
        [
          { minor: -7n, digits: 0 },
          { minor: 25n, digits: 1 }
        ],
        0
      )
    ).toEqual({
      minor: -45n,
      digits: 1
    });
  });

  it("keeps at least the currency's digits, and gives 0 for nothing", () => {
    expect(sumMinor([{ minor: 1500n, digits: 0 }], 2)).toEqual({ minor: 150_000n, digits: 2 });
    expect(sumMinor([], 2)).toEqual({ minor: 0n, digits: 2 });
  });
});
