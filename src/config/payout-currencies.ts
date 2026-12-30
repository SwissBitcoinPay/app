/**
 * Fiat currencies a merchant can be paid out in, by bank transfer to an IBAN: the payout provider
 * (Mt Pelerin, src/config/mtpelerin.ts) supports all of them. This list is the
 * only source, the app asks no API for it. The merchant's country of residence does not restrict
 * it.
 *
 * Adding a currency: also name it in every language (`currencies` and `currencyNames` in
 * src/i18n/locales/), give it a colour (src/theme/currency-colors.ts), map its countries in
 * src/lib/currencies.ts, so that it can be detected, and give it its flag there (`CURRENCY_FLAG`).
 *
 * Their rates come from CoinGecko, which quotes all of them (src/lib/rates/).
 */
export const PAYOUT_CURRENCIES = [
  "AUD",
  "CAD",
  "CHF",
  "CZK",
  "DKK",
  "EUR",
  "GBP",
  "HKD",
  "HUF",
  "JPY",
  "MXN",
  "NOK",
  "NZD",
  "PLN",
  "SEK",
  "SGD",
  "USD",
  "ZAR"
] as const;

/** ISO 4217 code of a payout currency. */
export type PayoutCurrency = (typeof PAYOUT_CURRENCIES)[number];

/** Used when nothing on the device points to a payout currency. */
export const DEFAULT_PAYOUT_CURRENCY: PayoutCurrency = "CHF";

export function isPayoutCurrency(code: string): code is PayoutCurrency {
  return (PAYOUT_CURRENCIES as readonly string[]).includes(code);
}

/**
 * The currencies offered as "Reference currency" (MerchantSettings.displayCurrency), in
 * alphabetical order: every payout currency, and the currencies that are not paid out, which
 * CoinGecko does not quote and the app prices through another one (BRIDGED_CURRENCIES,
 * src/lib/rates/sources.ts). A currency added here also gets its name in `currencyNames` of every
 * language and its flag (`CURRENCY_FLAG`).
 */
export const REFERENCE_CURRENCIES: readonly ReferenceCurrency[] = [
  ...PAYOUT_CURRENCIES,
  "OMR" as const,
  "RSD" as const,
  "XPF" as const
].sort();

/** ISO 4217 code of a reference currency. */
export type ReferenceCurrency = PayoutCurrency | "OMR" | "RSD" | "XPF";

export function isReferenceCurrency(code: string): code is ReferenceCurrency {
  return (REFERENCE_CURRENCIES as readonly string[]).includes(code);
}
