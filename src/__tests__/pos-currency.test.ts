import * as SecureStore from "expo-secure-store";

import { wipeDevice } from "@/features/settings/device-wipe";
import {
  NO_POS_CURRENCY,
  POS_CURRENCY_STORE_KEY,
  choosePosUnit,
  parseStoredPosCurrency,
  serializePosCurrency
} from "@/features/terminal/pos-currency-format";
import { loadPosCurrency, savePosCurrency } from "@/features/terminal/pos-currency-store";
import { BTC_UNIT, SATS_UNIT, isBitcoinUnit, posUnitOf } from "@/lib/terminal/pos-unit";

import type * as SecureStoreFake from "../../jest/expo-secure-store";

const secureStore = jest.requireMock<typeof SecureStoreFake>("expo-secure-store");

beforeEach(() => secureStore.items.clear());

describe("the till's currency on the device", () => {
  it("is kept under a name installed apps depend on", () => {
    expect(POS_CURRENCY_STORE_KEY).toBe("terminal-pos-currency");
    expect(JSON.parse(serializePosCurrency({ currency: "EUR", recent: ["EUR", "USD"] }))).toEqual({
      version: 1,
      currency: "EUR",
      recent: ["EUR", "USD"]
    });
  });

  it("reads what it wrote: a reference currency, sats, bitcoin, or none", () => {
    for (const currency of ["EUR", "JPY", "XPF", SATS_UNIT, BTC_UNIT, null]) {
      const choice = { currency, recent: ["USD", "GBP"] };
      expect(parseStoredPosCurrency(serializePosCurrency(choice))).toEqual(choice);
    }
  });

  it("reads a record absent, damaged or of a newer version as none, never as a choice", () => {
    expect(parseStoredPosCurrency(null)).toBeNull();
    expect(parseStoredPosCurrency("{not json")).toBeNull();
    expect(parseStoredPosCurrency("null")).toBeNull();
    expect(parseStoredPosCurrency('"EUR"')).toBeNull();
    expect(
      parseStoredPosCurrency(JSON.stringify({ version: 2, currency: "EUR", recent: [] }))
    ).toBeNull();
    expect(parseStoredPosCurrency(JSON.stringify({ currency: "EUR", recent: [] }))).toBeNull();
  });

  it("reads a unit no longer offered as the reference currency, and keeps only valid recent ones", () => {
    expect(
      parseStoredPosCurrency(
        JSON.stringify({
          version: 1,
          currency: "XYZ",
          recent: ["EUR", "eur", "EUR", 12, "SAT", "BTC", "USD", "GBP", "JPY"]
        })
      )
    ).toEqual({ currency: null, recent: ["EUR", "USD", "GBP"] });
    expect(parseStoredPosCurrency(JSON.stringify({ version: 1, currency: 5 }))).toEqual({
      currency: null,
      recent: []
    });
  });

  it("follows the reference currency again once it is chosen, and keeps 3 recent fiat currencies", () => {
    let choice = choosePosUnit(NO_POS_CURRENCY, "EUR", "CHF");
    expect(choice).toEqual({ currency: "EUR", recent: ["EUR"] });
    choice = choosePosUnit(choice, "USD", "CHF");
    choice = choosePosUnit(choice, "GBP", "CHF");
    choice = choosePosUnit(choice, "EUR", "CHF");
    expect(choice).toEqual({ currency: "EUR", recent: ["EUR", "GBP", "USD"] });
    choice = choosePosUnit(choice, "JPY", "CHF");
    expect(choice.recent).toEqual(["JPY", "EUR", "GBP"]);
    // Sats and bitcoin are always offered: not among the recent ones.
    choice = choosePosUnit(choice, SATS_UNIT, "CHF");
    expect(choice).toEqual({ currency: SATS_UNIT, recent: ["JPY", "EUR", "GBP"] });
    // The reference currency: nothing chosen, the till follows it.
    choice = choosePosUnit(choice, "CHF", "CHF");
    expect(choice).toEqual({ currency: null, recent: ["JPY", "EUR", "GBP"] });
  });

  it('is saved in the secure storage, read back, and forgotten by "Log out"', async () => {
    await expect(loadPosCurrency()).resolves.toBeNull();
    await savePosCurrency({ currency: "EUR", recent: ["EUR"] });
    await expect(loadPosCurrency()).resolves.toEqual({ currency: "EUR", recent: ["EUR"] });
    await wipeDevice();
    await expect(SecureStore.getItemAsync(POS_CURRENCY_STORE_KEY)).resolves.toBeNull();
    await expect(loadPosCurrency()).resolves.toBeNull();
  });

  it("reads an unreadable storage as none", async () => {
    secureStore.getItemAsync.mockRejectedValueOnce(new Error("Keychain unavailable"));
    await expect(loadPosCurrency()).resolves.toBeNull();
  });
});

describe("the till's currency in the browser", () => {
  const entries = new Map<string, string>();
  const web = jest.requireActual<typeof import("@/features/terminal/pos-currency-store.web")>(
    "@/features/terminal/pos-currency-store.web"
  );

  beforeAll(() => {
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        getItem: (key: string) => entries.get(key) ?? null,
        setItem: (key: string, value: string) => void entries.set(key, String(value)),
        removeItem: (key: string) => void entries.delete(key)
      }
    });
  });

  afterAll(() => {
    delete (globalThis as { localStorage?: unknown }).localStorage;
  });

  it("is kept in localStorage under the same name", async () => {
    await expect(web.loadPosCurrency()).resolves.toBeNull();
    await web.savePosCurrency({ currency: BTC_UNIT, recent: ["USD"] });
    expect(parseStoredPosCurrency(entries.get(POS_CURRENCY_STORE_KEY) ?? null)).toEqual({
      currency: BTC_UNIT,
      recent: ["USD"]
    });
    await expect(web.loadPosCurrency()).resolves.toEqual({ currency: BTC_UNIT, recent: ["USD"] });
  });
});

describe("the keypad's units", () => {
  it("counts a fiat currency in its digits, up to 99 999 of it", () => {
    expect(posUnitOf("EUR")).toEqual({
      code: "EUR",
      currency: "EUR",
      digits: 2,
      saleDigits: 2,
      max: 9_999_999
    });
    expect(posUnitOf("JPY")).toMatchObject({ digits: 0, saleDigits: 0, max: 99_999 });
    expect(posUnitOf("OMR")).toMatchObject({ digits: 3, saleDigits: 3, max: 99_999_999 });
    expect(isBitcoinUnit(posUnitOf("EUR"))).toBe(false);
  });

  it("counts sats and bitcoin in sats, recorded as SAT with 0 digits, up to 999 999 999 sats", () => {
    expect(posUnitOf(SATS_UNIT)).toEqual({
      code: "SAT",
      currency: "SAT",
      digits: 0,
      saleDigits: 0,
      max: 999_999_999
    });
    expect(posUnitOf(BTC_UNIT)).toEqual({
      code: "BTC",
      currency: "SAT",
      digits: 8,
      saleDigits: 0,
      max: 999_999_999
    });
    expect(isBitcoinUnit(posUnitOf(SATS_UNIT))).toBe(true);
    expect(isBitcoinUnit(posUnitOf(BTC_UNIT))).toBe(true);
  });
});
