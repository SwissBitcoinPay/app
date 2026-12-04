import { SATS_CURRENCY } from "@/lib/sats";

import { currencyDigits, maxMinorUnits } from "./amount";

/*
 * What the point of sale's keypad counts in: a fiat currency (the account's reference currency or
 * another one chosen on the device, src/features/terminal/pos-currency-format.ts), sats or bitcoin.
 * A sale typed in sats or in BTC is recorded in sats (SATS_CURRENCY, 0 digits: checkout-spec's
 * convention for an amount without a fiat price), never in BTC with 8 digits, which the records'
 * readers refuse (digits up to 4). Its minor unit is the sat either way: 1 BTC typed is
 * 100 000 000 sats, 8 digits of the keypad.
 */

/** The code of the keypad's unit for sats (the recorded currency itself). */
export const SATS_UNIT = SATS_CURRENCY;

/** The code of the keypad's unit for bitcoin, typed with 8 decimals, recorded in sats. */
export const BTC_UNIT = "BTC";

/** Largest amount in sats or BTC the keypad takes: 999 999 999 sats, 9.99999999 BTC. */
export const MAX_SATS_UNITS = 999_999_999;

export type PosUnit = {
  /** What the keypad counts in: an ISO code, SATS_UNIT or BTC_UNIT. */
  code: string;
  /** The currency the sale is recorded in: the code, SATS_CURRENCY for sats and BTC. */
  currency: string;
  /** Decimal digits the keypad shows: the currency's (currencyDigits), 0 for sats, 8 for BTC. */
  digits: number;
  /** Decimal digits of the recorded amount: the keypad's, but 0 for BTC (sats). */
  saleDigits: number;
  /** Largest keypad value, in minor units (sats for sats and BTC). */
  max: number;
};

/** Whether the unit is sats or bitcoin: an amount fixed in sats, without a rate. */
export function isBitcoinUnit(unit: PosUnit): boolean {
  return unit.currency === SATS_CURRENCY;
}

/** The keypad's unit of `code` (a fiat currency's code, SATS_UNIT or BTC_UNIT). */
export function posUnitOf(code: string): PosUnit {
  if (code === SATS_UNIT) {
    return { code, currency: SATS_CURRENCY, digits: 0, saleDigits: 0, max: MAX_SATS_UNITS };
  }
  if (code === BTC_UNIT) {
    return { code, currency: SATS_CURRENCY, digits: 8, saleDigits: 0, max: MAX_SATS_UNITS };
  }
  const digits = currencyDigits(code);
  return { code, currency: code, digits, saleDigits: digits, max: maxMinorUnits(digits) };
}
