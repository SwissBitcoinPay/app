import { LEGACY_CARD_HOST } from "./card";

/*
 * The migration of a v2 merchant (Swiss Bitcoin Pay, SwissBitcoinPay/app 2.7.x, the app this one
 * replaces on the stores) to sattle.me: what
 * the v2 app left on the device, its server, and its wallet.
 */

/**
 * The v2 server, the only host the migration asks: the v2 app's own
 * (`API_ENDPOINT` of its build), which serves the v2 cards too.
 */
export const LEGACY_V2_HOST = LEGACY_CARD_HOST;

/** Per request to the v2 server: the merchant waits on the migration's screen. */
export const LEGACY_V2_TIMEOUT_MS = 15_000;

/**
 * The last day the v2 service takes payments and pays out: its merchant accounts until the first
 * date, its card accounts until the second. ISO dates, shown in the device's locale ("What
 * changes").
 */
export const LEGACY_MERCHANT_SERVICE_END = "2026-12-31";
export const LEGACY_CARD_SERVICE_END = "2027-12-31";

/**
 * The account of the v2 app's own wallet: BIP-84, native SegWit, account 0 of mainnet, without
 * passphrase (SwissBitcoinPay/app, `generateBtcAddress.ts`: `BIP84.fromMnemonic(words, undefined,
 * false).deriveAccount(0)`). Its receive chain (0) is where the v2 server paid it out, a new address
 * each time (the first one without history); its change chain (1) where the v2 app's own sends left
 * their change.
 */
export const LEGACY_WALLET_ACCOUNT_PATH = "m/84'/0'/0'";

/**
 * Unused addresses in a row after which a chain of the v2 wallet is taken to end: BIP-44's gap
 * limit, which the v2 app's wallet read with too (`/v1/transactions/by-address`, 20). The v2 server
 * never leaves a gap: each payout goes to the first address without history.
 */
export const LEGACY_WALLET_GAP_LIMIT = 20;

/**
 * Addresses of the v2 wallet asked at once of the explorer: a wallet paid out daily for a year has
 * some 365 of them to read at its first transfer.
 */
export const LEGACY_WALLET_SCAN_CONCURRENCY = 4;

/*
 * The pace of the reads of the v2 wallet's addresses (src/lib/onchain/pace.ts): mempool.space
 * limits each device's requests, and publishes neither its limits nor how long it bans past them
 * (its documentation names HTTP 429 only). Estimates, not measured: the journal's "The explorer
 * asked to slow down" tells whether they hold.
 */

/**
 * Addresses read at once, without waiting. Small: mempool.space also serves the account's wallet
 * from the same IP address, and a wallet used little has some 40 of them to read.
 */
export const LEGACY_WALLET_SCAN_BURST = 10;

/** Past the burst, one address read every this many ms... */
export const LEGACY_WALLET_SCAN_SPACING_MS = 250;

/** ...doubled at each refusal of the explorer, up to this. */
export const LEGACY_WALLET_SCAN_MAX_SPACING_MS = 2_000;

/**
 * The pauses after the explorer refused a read without saying how long to wait (`Retry-After`), or
 * did not answer it, one after the other, the last one again; back to the first after a read it
 * answered.
 */
export const LEGACY_WALLET_SCAN_COOLDOWNS_MS: readonly number[] = [
  5_000, 10_000, 20_000, 40_000, 60_000
];

/** The longest wait of an explorer's `Retry-After` taken: one asking more waits this. */
export const LEGACY_WALLET_SCAN_MAX_RETRY_AFTER_MS = 120_000;

/**
 * How long after the explorer's last answer a read left without one is waited out and made again,
 * instead of failing the look.
 */
export const LEGACY_WALLET_SCAN_SILENCE_MS = 5 * 60_000;

/**
 * How long a look over the v2 wallet that did not end (a failure, the app sent to the background)
 * is taken up where it stopped by the next one, from its start: past it, the next one reads from
 * the start. In memory only: an app stopped reads from the start.
 */
export const LEGACY_WALLET_SCAN_RESUME_MS = 30 * 60_000;

/**
 * Most addresses read on a chain of the v2 wallet: far above what years of daily payouts made
 * (each payout one address), a bound against an explorer that would say every address is used.
 */
export const LEGACY_WALLET_MAX_ADDRESSES = 5_000;

/**
 * Most coins one transfer spends: a transaction stays far below the network's standard size
 * (100 000 vB; a coin is 68 vB) and the device signs it in a moment. More are moved by the next
 * transfer.
 */
export const LEGACY_WALLET_MAX_INPUTS = 500;

/**
 * Once the v2 wallet was emptied, how often "Wallet" looks again whether the v2 service paid
 * it something since (its last payouts, a till still on the v2 app): at most once in this time.
 */
export const LEGACY_WALLET_WATCH_INTERVAL_MS = 6 * 3600 * 1000;

/**
 * The v2 web apps (SwissBitcoinPay/app on `app.`, the v2 dashboard on `dashboard.`), which
 * send their users to this web app with what the migration needs (handoff.ts). This app sends a
 * browser back to one of them, by its name in the request
 * (`#sbp-from=<name>`), to fetch the hand-off: never to any other origin.
 */
export const LEGACY_V2_WEB_ORIGINS = {
  app: "https://app.swiss-bitcoin-pay.ch",
  dashboard: "https://dashboard.swiss-bitcoin-pay.ch"
} as const;

/** The page of a v2 web app that answers a hand-off's request (handoff.ts). */
export const LEGACY_V2_HANDOFF_PATH = "/sattleme";

/**
 * An image (1×1 PNG) only a v2 web app of `app.` that answers the v2 wallet's request serves: the
 * welcome screen loads it before it sends the browser there (store.web.ts). A v2 web app without
 * that page answers any path with its own index.html, which no browser loads as an image.
 */
export const LEGACY_V2_RELAY_PROBE_PATH = "/sattleme-relay.png";

/**
 * How long the migration's choice waits for that image after "A merchant account" or "Both"
 * (src/app/migration/choice.tsx): past it (offline, slow), the migration starts without the v2
 * wallet's hand-off.
 */
export const LEGACY_V2_RELAY_PROBE_TIMEOUT_MS = 3_000;

/**
 * How long a hand-off's request waits for its answer: the owner may write down the v2 wallet's 12
 * words on the v2 web app meanwhile.
 */
export const LEGACY_V2_HANDOFF_TTL_MS = 30 * 60 * 1000;

/**
 * The comment (LUD-12) of every payout the v2 server makes to a sattle.me Lightning address
 * (its `SATTLEME_PAYOUT_COMMENT`): what the v2
 * account still owed at its migration, and what settled later. Funds of the v2 service, no takings:
 * the split's sale never counts them (src/lib/mtpelerin/split.ts). **Never change** it: the v2
 * server writes it as it is. A payer who wrote it on a payment of their own only keeps that payment
 * out of the split's proposal.
 */
export const LEGACY_PAYOUT_COMMENT = "sbp-v2-migration";
