import type { PaceSettings } from "@/lib/onchain/pace";

import type { PayoutCurrency } from "./payout-currencies";

/*
 * "Sell" and a card's top-up from the bank through Mt Pelerin: what the app asks of it and with
 * what. Every build talks to Mt Pelerin's production, the staging app too
 * (src/lib/mtpelerin/environment.ts), as a card's top-up opens its own page (its widget), which is
 * production's.
 */

/**
 * Mt Pelerin's production environment, every build's. It receives the device's IP
 * address and what the merchant sends: phone number, e-mail, Lightning address, bank accounts
 * (their IBAN, holder's name and address) and its sales (privacy policy notes).
 */
export const MTPELERIN_URL = "https://api.mtpelerin.com";

/**
 * The referrer code posted for every new profile, right before `PUT /persons`. A public code, no
 * secret: an empty one would post no referral at all.
 */
export const MTPELERIN_REFERRAL_CODE = "cN9Kr3vP";

/**
 * `wid`: sattle.me's integration token, sent on every order, which tells Mt Pelerin the order
 * comes from this integration (the referral is the code above). No secret: the same token
 * as the widget's `_ctkn` parameter, which a widget's page shows; the secret of an integration is
 * its report key, which the app never holds.
 */
export const MTPELERIN_WID = "354c5694-8798-400c-9139-d4d4e9715fde";

/**
 * The network of the merchant's Lightning address (`network_in` of an order), and its asset:
 * `GET /forms/mtp-config` lists asset 080 (sat) on `lightning_mainnet`. Its symbol
 * and decimals (`currency_in`, `amount_in`'s unit) are read from the configuration, never assumed.
 */
export const LIGHTNING_NETWORK_ID = "lightning_mainnet";
export const LIGHTNING_ASSET = "080";

/**
 * The fields of a Lightning account at Mt Pelerin (`bank_code`, `bank_name`, `currency`), as its
 * example writes them.
 */
export const LIGHTNING_ACCOUNT_FIELDS = {
  bank_code: "BTC",
  bank_name: "Lightning",
  currency: "BTC"
} as const;

/** `deviceInfo.platform` of `POST /devices/add`: the app's name. */
export const DEVICE_PLATFORM = "sattle.me";

/**
 * The languages `language` accepts (the language of Mt Pelerin's e-mails). The app's other
 * language, Finnish, gets English.
 */
export const MTPELERIN_LANGUAGES = ["fr", "en", "de", "it", "es", "pt"] as const;

/** The balance from which "Sell" is offered: a sale of a few sats and its fees. */
export const SELL_MIN_BALANCE_SATS = 10n;

/**
 * The currencies a sale is wired in (`currency_out`), a bank account's currency, chosen by the
 * merchant: the 18 of Mt Pelerin's "Sell crypto" page ("withdraw funds in 18 fiat currencies"),
 * its bank-transfer currencies, the app's payout currencies too (`satisfies`: each has its flag
 * and its name).
 * Written here, never read from Mt Pelerin: no call of its API lists them (`GET /currencies/fiats`
 * refuses a user's token), and those that take a currency do not prove Mt Pelerin wires it (on
 * dev/test, `POST /orders/create` took "BRL" and `PUT /accounts` "XYZ").
 */
export const SELL_CURRENCIES = [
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
] as const satisfies readonly PayoutCurrency[];

export type SellCurrency = (typeof SELL_CURRENCIES)[number];

/**
 * At most 999 CHF of value per single transfer or per month, and 11,988 CHF a year, fees
 * included: the limits of a profile without identity verification, in centimes. "Sell" verifies
 * no identity itself.
 */
export const SELL_LIMITS_CHF_MINOR = { sale: 99_900, month: 99_900, year: 1_198_800 } as const;

/**
 * What a profile whose identity Mt Pelerin approved may sell, in centimes: "Once a user verifies
 * identity, the CHF 999 limit is lifted and transactions can be made up to CHF 100k per
 * transaction", and a sell's "Max. sell: CHF 100,000 (or equivalent in other currencies)", beyond
 * it Mt Pelerin's OTC service (developers.mtpelerin.com, "Identity verification" and "Off-ramp
 * pricing"); Mt Pelerin's widget too (`MAX_AMOUNT: 1e5`).
 * Neither names a monthly or yearly limit for it, nor whether the fees count: none is told. Past
 * the limits without a verification, the widget only warns an identified person that the origin
 * of the funds may be asked.
 */
export const SELL_LIMITS_IDENTIFIED_CHF_MINOR = { sale: 10_000_000 } as const;

/**
 * The least a sale wires, in the minor units of its currency, never 0: one, 0.01 CHF or EUR, 1 JPY.
 * Mt Pelerin sets no minimum of its own: dev/test took an order of 1 sat for 0 CHF.
 */
export const SELL_MIN_WIRED_MINOR = 1;

/**
 * The split's sale (src/lib/mtpelerin/split.ts): how far back its
 * last sale is looked for among Mt Pelerin's orders, a period at a time from now, each four
 * times the one before: seven days first (a sale made since is found in one read), then back to
 * when the split was set.
 */
export const SPLIT_ORDERS_FIRST_SPAN_MS = 7 * 24 * 60 * 60_000;

/**
 * How long after its rate's lock ended an order of the split's sale without funds at Mt Pelerin is
 * still looked for among the wallet's payments when the sales are listed (flow.ts `orders`): a
 * payment sent in its last minute and told late by Mt Pelerin. Past it, the order sold nothing, as
 * limits.ts already counts an order without funds once its rate ended; the wallet is read for a
 * day of payments at most, never for every order the panel made in the year.
 */
export const SPLIT_UNFUNDED_GRACE_SECONDS = 24 * 3600;

/**
 * The balance from which Mt Pelerin wires a bank account's deferred sells, in centimes of CHF: the
 * equivalent of 50 CHF (Mt Pelerin's figure; the API gives it nowhere). Shown to the merchant
 * only: Mt Pelerin decides the transfer.
 */
export const SPLIT_PAYOUT_THRESHOLD_CHF_MINOR = 5_000;

/**
 * Mt Pelerin's fee on a sale wired at once below its threshold (1 CHF, EUR or GBP, or the
 * equivalent of 1 CHF in other currencies, below the equivalent of 50 CHF; free above), in minor
 * units: 1 of the sale's currency where it is one of
 * `currencies` (all three of two decimals), else the equivalent of 1 CHF; none from
 * `belowChfMinor`, the sale's value in centimes of CHF. Mt Pelerin's, told to the merchant before
 * choosing and taken from what it receives (src/lib/mtpelerin/transfer-fee.ts): the app takes
 * nothing.
 */
export const SELL_TRANSFER_FEE = {
  minor: 100,
  currencies: ["CHF", "EUR", "GBP"],
  belowChfMinor: 5_000
} as const;

/**
 * Where a merchant is identified (KYC or KYB, directly with Mt Pelerin): Mt Pelerin's own app,
 * with the phone number of the login (a profile made by SMS is found again by SMS, on its hosted
 * pages too); a company's file is its KYB (the hosted flow at kyb.mtpelerin.com).
 */
export const MTPELERIN_IDENTITY_URL = "https://app.mtpelerin.com";

/**
 * `reference`: the bank transfer's communication, within 35 characters of `A-Z`, `0-9`, space,
 * `-` and `/`; the same for every sale.
 */
export const SELL_REFERENCE = "SATTLEME";

/**
 * How often a screen that waits for Mt Pelerin reads again, while it shows: a sale's progress. The
 * app's own pace, never shown as Mt Pelerin's delay.
 */
export const MTPELERIN_POLL_MS = 60_000;

/** How long after the last key an amount is estimated: one call per pause, not per key. */
export const SELL_ESTIMATE_DELAY_MS = 600;

/**
 * The sats an estimate is asked for to read Mt Pelerin's price of 1 sat in a currency
 * (`exchangeRate.mid`, the same whatever the amount: 10 000 and 5 000 sats gave 0.00054334 on
 * dev/test). An estimate creates nothing.
 */
export const SELL_RATE_PROBE_SATS = 100_000n;

/** How often "Sell"'s sale reads Mt Pelerin's rate again, while it shows. */
export const SELL_RATE_REFRESH_MS = 60_000;

/**
 * Mt Pelerin's page (its widget) where a card is topped up from the bank, in the system's browser:
 * the purchase is made there, by bank transfer or bank card. It receives what its link holds
 * (buy-link.ts): the card's Lightning address, the card wallet's signature of a code (its identity
 * public key, which the address's LNURL server tells), the app's language and the account's
 * currency, and the phone number of the account's Mt Pelerin profile when one is logged in
 * (privacy policy notes).
 */
export const MTPELERIN_WIDGET_URL = "https://widget.mtpelerin.com/";

/** The symbol of the Lightning network's asset, sats, on Mt Pelerin's page (`bdc`, `crys`). */
export const WIDGET_LIGHTNING_ASSET = "sat";

/** The currencies a bank card pays in on Mt Pelerin's page; a bank transfer takes SELL_CURRENCIES. */
export const BUY_CARD_CURRENCIES = ["CHF", "EUR", "GBP", "USD"] as const;

/** Mt Pelerin's support, which delivers a card's top-up: what a card holder writes to. */
export const MTPELERIN_SUPPORT_EMAIL = "hello@mtpelerin.com";

/**
 * How long the phone number of the account's Mt Pelerin profile is waited for before a top-up's
 * link is made without it: never a link held back by a slow answer.
 */
export const BUY_PHONE_READ_MS = 3_000;

/**
 * How far back a card's top-up ordered and not paid yet ("Transfer awaited") is looked for among Mt
 * Pelerin's orders: the week its orders' list reads by default.
 */
export const BUY_AWAITED_MS = 7 * 24 * 60 * 60_000;

/**
 * The pace of the reads of Mt Pelerin's lists, orders and transactions (orders-pace.ts): 4 calls a
 * second at most, one after the other, fewer once it asks to slow down.
 */
export const MTP_ORDERS_PACE: PaceSettings = {
  burst: 1,
  spacingMs: 250,
  maxSpacingMs: 4_000,
  cooldownsMs: [2_000, 5_000, 15_000, 30_000],
  maxRetryAfterMs: 60_000,
  silenceMs: 30_000,
  retryMs: 1_000
};

/** A period's orders are first read whole, up to this many pages; longer, slice by slice. */
export const ORDERS_WHOLE_READ_PAGES = 5;

/**
 * The slices a long period is read by, from now back: the first of a day, for the latest sales to
 * show at once, each next one up to three times what is read already, a month at most.
 */
export const ORDERS_FIRST_SLICE_SECONDS = 24 * 3600;
export const ORDERS_MAX_SLICE_SECONDS = 30 * 24 * 3600;

/** How long the orders read answer another screen without asking Mt Pelerin again. */
export const ORDERS_REUSE_MS = 10_000;

/** The most orders the browser's copy holds, the newest: `localStorage` takes about 5 MB a site. */
export const ORDERS_STORE_MAX_WEB = 8_000;

/** The sales "Your sales" shows first, and adds at each "Show more". */
export const SALES_PAGE = 20;
