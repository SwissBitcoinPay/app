import { bytesToHex } from "@noble/hashes/utils.js";
import { sha256 } from "@noble/hashes/sha2.js";

import currencyTable from "@/config/currencies.json";
import { SELL_CURRENCIES } from "@/config/mtpelerin";
import { PAYOUT_CURRENCIES } from "@/config/payout-currencies";
import { currencyDigits, rescaleMinor } from "@/lib/terminal/amount";

/*
 * The decimals of every currency come from checkout-spec's table (sattleme/checkout-spec 1.0.0,
 * `currencies.json`), the same on every platform: never from `Intl`, whose data differs between
 * platforms and versions (CLDR 48 gives 0 for COP, HUF, IDR and PKR, 2 for RSD).
 */

// Node's types are not loaded (tsconfig `types` only lists jest): only what this test needs.
declare const __dirname: string;
const fs = jest.requireActual<{ readFileSync(path: string): Uint8Array }>("fs");
const { join } = jest.requireActual<{ join(...segments: string[]): string }>("path");

/** `currencies.json`'s SHA-256 in checkout-spec's manifest.json (1.0.0). */
const SPEC_HASH = "97c96880537d86c39f3302a08d5ba5d943b23cd141108d83da5d3781239bd9f1";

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
  // A platform that says 0 for every currency, as CLDR 48 does for HUF.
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
  // CLDR 48 (Chrome 156, Node 22.23): 0; the table, CLDR 47, Hermes on iOS: 2.
  for (const code of ["HUF", "COP", "IDR", "PKR"]) expect(currencyDigits(code)).toBe(2);
  // CLDR 48 in Node and Hermes on iOS: 2; the table and Chrome 156: 0.
  expect(currencyDigits("RSD")).toBe(0);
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
