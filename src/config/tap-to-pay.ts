import Constants from "expo-constants";

import currencyTable from "./currencies.json";

/*
 * Bank card payments on the phone itself (Stripe Terminal's Tap to Pay, docs/bank-card-payments.md):
 * the merchant's own Stripe account, reached with a restricted key the merchant creates and pastes.
 * The app refuses no country: Stripe decides, and the app only carries what it knows of a country
 * (its local currency, France's card brands, Canada's Interac).
 */

/** Lowest Android version Stripe's Tap to Pay runs on: Android 13. */
export const TAP_TO_PAY_MIN_ANDROID_API = 33;

/** Stripe's API: connection tokens, locations, payment links (src/lib/tap-to-pay/stripe-api.ts). */
export const STRIPE_API_ORIGIN = "https://api.stripe.com";

/**
 * Where the merchant creates the restricted key, filled in: its name, and the three permissions it
 * needs (Terminal connection tokens, Terminal locations and Payment Links, all written), nothing
 * else.
 */
export const STRIPE_KEY_CREATION_URL =
  "https://dashboard.stripe.com/apikeys/create?name=sattle.me" +
  "&permissions%5B%5D=rak_terminal_connection_token_write" +
  "&permissions%5B%5D=rak_terminal_location_write" +
  "&permissions%5B%5D=rak_payment_links_write";

/** Stripe's list of the account's keys: where a former key is deleted. */
export const STRIPE_API_KEYS_URL = "https://dashboard.stripe.com/apikeys";

/**
 * A payment's page in the merchant's Stripe dashboard, by its PaymentIntent's id (`pi_…`): in its
 * test data for a payment of Stripe's test mode. Without the account's id, which the restricted
 * key cannot read: Stripe opens it in the account the browser is signed in to.
 */
export function stripePaymentUrl(paymentIntent: string, test: boolean): string {
  return `https://dashboard.stripe.com/${test ? "test/" : ""}payments/${encodeURIComponent(paymentIntent)}`;
}

/**
 * A Stripe Payment Link's page in the merchant's dashboard (`plink_…`), as stripePaymentUrl: the
 * payment of a payment link of sattle.me is found there.
 */
export function stripePaymentLinkUrl(paymentLink: string, test: boolean): string {
  return `https://dashboard.stripe.com/${test ? "test/" : ""}payment-links/${encodeURIComponent(paymentLink)}`;
}

/** The address of a Stripe Payment Link's page, the only one a payer is ever sent to. */
export const STRIPE_PAYMENT_LINK_URL = /^https:\/\/buy\.stripe\.com\/[A-Za-z0-9_]{1,64}$/;

/** A Stripe Payment Link's id. */
export const STRIPE_PAYMENT_LINK_ID = /^plink_[A-Za-z0-9]{1,64}$/;

/**
 * Stripe Terminal takes payments in the local currency of the account's country only
 * (docs.stripe.com/terminal/payments/regional): each country Stripe lists, and its currency. A
 * country absent from this table is tried as it is: Stripe's refusal is shown then.
 */
export const STRIPE_COUNTRY_CURRENCIES: Readonly<Record<string, string>> = {
  AT: "EUR",
  BE: "EUR",
  BG: "EUR",
  CY: "EUR",
  EE: "EUR",
  ES: "EUR",
  FI: "EUR",
  FR: "EUR",
  DE: "EUR",
  HR: "EUR",
  IE: "EUR",
  IT: "EUR",
  LT: "EUR",
  LU: "EUR",
  LV: "EUR",
  MT: "EUR",
  NL: "EUR",
  PT: "EUR",
  SI: "EUR",
  SK: "EUR",
  GB: "GBP",
  GI: "GBP",
  CH: "CHF",
  LI: "CHF",
  US: "USD",
  CA: "CAD",
  MX: "MXN",
  AU: "AUD",
  NZ: "NZD",
  SG: "SGD",
  HK: "HKD",
  MY: "MYR",
  JP: "JPY",
  DK: "DKK",
  SE: "SEK",
  NO: "NOK",
  PL: "PLN",
  CZ: "CZK",
  HU: "HUF",
  RO: "RON"
};

/*
 * How Stripe's API writes an amount (docs.stripe.com/currencies): an integer of the currency's
 * minor units, two decimals for every currency it does not list below. A country absent from
 * STRIPE_COUNTRY_CURRENCIES is tried with the sale's currency: an amount in any of them is written
 * as Stripe writes that currency, or not sent.
 */

/** Stripe's zero-decimal currencies: an amount is a number of whole units, 500 JPY is 500. */
const STRIPE_ZERO_DECIMAL_CURRENCIES: readonly string[] = [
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

/**
 * Zero-decimal currencies Stripe's API still writes with two decimals, always 00 (its special
 * cases; UGX is on its zero-decimal list too, written this way): 5 ISK is 500, and no fraction of
 * a unit is charged.
 */
const STRIPE_WHOLE_UNITS_IN_HUNDREDTHS: readonly string[] = ["ISK", "UGX"];

/**
 * Stripe's three-decimal currencies, whose amounts end in 0: 5.120 KWD is 5120, 5.124 KWD is not
 * taken.
 */
const STRIPE_THREE_DECIMAL_CURRENCIES: readonly string[] = ["BHD", "JOD", "KWD", "OMR", "TND"];

/**
 * Decimal digits of the amounts Stripe's API takes in `currency`: 0 for its zero-decimal
 * currencies, 3 for its three-decimal ones, 2 for every other, ISK and UGX included (whole units,
 * stripeAmountMultiple). The Hungarian forint and the New Taiwan dollar are two-decimal in a
 * payment, whatever the app's own digits for them (whole units in Stripe's payouts only). An
 * amount is sent only in a currency of known format: stripeAmountMultiple is not null.
 */
export function stripeCurrencyDigits(currency: string): number {
  if (STRIPE_ZERO_DECIMAL_CURRENCIES.includes(currency)) return 0;
  if (STRIPE_THREE_DECIMAL_CURRENCIES.includes(currency)) return 3;
  return 2;
}

/**
 * What every amount Stripe's API takes in `currency` is a multiple of, in its minor units
 * (stripeCurrencyDigits): 100 for ISK and UGX (whole units), 10 for the three-decimal currencies
 * (last digit 0), 1 for every other. Null for a code of no currency of the app's table
 * (currencies.json, ISO 4217's currencies a sale may be priced in): how Stripe writes it is not
 * known, so no amount is sent in it.
 */
export function stripeAmountMultiple(currency: string): number | null {
  if (!Object.prototype.hasOwnProperty.call(currencyTable.currencies, currency)) return null;
  if (STRIPE_WHOLE_UNITS_IN_HUNDREDTHS.includes(currency)) return 100;
  if (STRIPE_THREE_DECIMAL_CURRENCIES.includes(currency)) return 10;
  return 1;
}

/** The local currency Stripe takes in `country`, null for a country of no known currency. */
export function stripeCurrencyOf(country: string): string | null {
  return Object.prototype.hasOwnProperty.call(STRIPE_COUNTRY_CURRENCIES, country)
    ? STRIPE_COUNTRY_CURRENCIES[country]!
    : null;
}

/** A card brand the screen shows by its mark (src/features/tap-to-pay/BrandMarks.tsx). */
export type CardBrand = "cb" | "visa" | "mastercard";

/**
 * The marks shown with the bank card's button: France's co-badged cards (Cartes Bancaires with
 * Visa or Mastercard) show the three brands, all of the same size; elsewhere Visa and Mastercard.
 */
export function cardBrandsOf(country: string): CardBrand[] {
  return country === "FR" ? ["cb", "visa", "mastercard"] : ["visa", "mastercard"];
}

/** Countries whose debit cards are Interac's: a payment there also accepts `interacPresent`. */
export const INTERAC_COUNTRIES: readonly string[] = ["CA"];

/**
 * Countries where a location is not created from the app: Japan's asks its address in kana and
 * kanji. The merchant picks one created in Stripe.
 */
export const NO_LOCATION_CREATION_COUNTRIES: readonly string[] = ["JP"];

/** What a location's address holds beyond its street and its country, which every country asks. */
export type LocationAddressField = "line2" | "postalCode" | "city" | "state";

/**
 * What Stripe requires of a location's address besides its street, where it is not the postal code
 * and the city alone (docs.stripe.com/terminal/fleet/locations-and-zones, "Required Address
 * Properties").
 */
const LOCATION_REQUIRED_FIELDS: Readonly<Record<string, readonly LocationAddressField[]>> = {
  AU: ["postalCode", "city", "state"],
  CA: ["postalCode", "city", "state"],
  ES: ["postalCode", "city", "state"],
  IT: ["postalCode", "city", "state"],
  US: ["postalCode", "city", "state"],
  MX: ["line2", "postalCode", "city", "state"],
  BG: ["postalCode"],
  CY: ["postalCode"],
  HR: ["postalCode"],
  IE: ["postalCode"],
  MT: ["postalCode"],
  SG: ["postalCode"],
  SI: ["postalCode"],
  HK: ["state"],
  GI: []
};

/**
 * The fields of a new location's address in `country`, besides its street and its country: those
 * asked for, and those Stripe requires. The postal code and the city are always asked for, the
 * others where they are required only. A country Stripe's list lacks: the postal code and the city,
 * and Stripe decides.
 */
export function locationAddressFields(country: string | null): {
  shown: readonly LocationAddressField[];
  required: readonly LocationAddressField[];
} {
  const required =
    country !== null && Object.prototype.hasOwnProperty.call(LOCATION_REQUIRED_FIELDS, country)
      ? LOCATION_REQUIRED_FIELDS[country]!
      : (["postalCode", "city"] as const);
  const shown = (["line2", "postalCode", "city", "state"] as const).filter(
    (field) => field === "postalCode" || field === "city" || required.includes(field)
  );
  return { shown, required };
}

/**
 * Whether this iOS build may take bank cards: it carries Apple's Tap to Pay entitlement, which its
 * variant's grant covers for its signing (app.config.ts, IOS_TAP_TO_PAY_GRANTS). Read from the
 * build's `extra`; false when absent.
 */
export function iosTapToPayEnabled(): boolean {
  const extra = Constants.expoConfig?.extra as { tapToPayIos?: unknown } | undefined;
  return extra?.tapToPayIos === true;
}
