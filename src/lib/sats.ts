/**
 * 21 000 000 BTC in sats: no amount is larger. A safe integer, so exact as a JSON number (the
 * records that carry amounts as numbers: leases, witnesses, checkout links).
 */
export const MAX_SATS = 2_100_000_000_000_000;

/** Whether `value` is a whole number of sats from 1 to MAX_SATS, as a JSON number. */
export function isSatsNumber(value: unknown): value is number {
  return (
    typeof value === "number" && Number.isSafeInteger(value) && value >= 1 && value <= MAX_SATS
  );
}

/**
 * The currency of an amount asked in sats alone, without digits: its `minor` is the sats
 * (checkout-spec: an integration's order priced in sats; the point of sale's sale typed in sats or
 * BTC). Never a currency of CoinGecko: its price of 1 BTC is 100 000 000, at every hour
 * (src/lib/rates/sources.ts).
 */
export const SATS_CURRENCY = "SAT";
