import { parseBankCardLink, type BankCardLink } from "./link";

/*
 * What a device keeps of bank card payments, in its secure storage, per profile slot
 * (src/lib/profiles/slots.ts): the Stripe link it takes them with, and the one payment whose
 * outcome Stripe has not told yet; and, for the whole device, Stripe's refusal of the phone.
 * Persisted names: never rename them (device-wipe.ts lists them).
 */

/** The device's Stripe link (BankCardRecord). */
export const BANK_CARD_RECORD_KEY = "terminal-bank-card";

/** The payment sent to Stripe whose outcome is not known yet (PendingBankCardPayment). */
export const BANK_CARD_PENDING_KEY = "terminal-bank-card-pending";

/** Stripe's refusal of this phone (BankCardRefusalRecord): the phone's, never a profile slot's. */
export const BANK_CARD_REFUSAL_KEY = "tap-to-pay-device-refusal";

const ACCOUNT = /^(?:[0-9a-f]{64}|[0-9a-f]{66})$/i;

/**
 * The Stripe link of the account of the profile it was saved with (profileAccount): the owner's
 * devices save it from the settings, an employee's from its channel; null once there is none.
 */
export type BankCardRecord = {
  /** Format of this record. A change of format needs a new version and a migration. */
  version: 1;
  account: string;
  link: BankCardLink | null;
};

export const BANK_CARD_RECORD_VERSION = 1;

export function parseBankCardRecord(value: unknown): BankCardRecord | null {
  if (value === null || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (v.version !== BANK_CARD_RECORD_VERSION || typeof v.account !== "string") return null;
  if (!ACCOUNT.test(v.account)) return null;
  if (v.link === null) return { version: BANK_CARD_RECORD_VERSION, account: v.account, link: null };
  const link = parseBankCardLink(v.link);
  return link ? { version: BANK_CARD_RECORD_VERSION, account: v.account, link } : null;
}

/**
 * A payment whose confirmation went to Stripe without a known answer (the app closed, the network
 * lost), and the sale it was for: never a second debit of the card for that sale while it is kept.
 * Read again from Stripe with its client secret; one the SDK gave none for is never read again by
 * the app (checked in Stripe's dashboard, by its id).
 */
export type PendingBankCardPayment = {
  /** Format of this record. A change of format needs a new version and a migration. */
  version: 1;
  account: string;
  /** The Stripe link the payment was taken with (bankCardLinkId, link.ts). */
  link: string;
  /** The PaymentIntent's id (`pi_…`), as Stripe's dashboard shows it; null when the SDK gave none. */
  paymentIntentId: string | null;
  /** The PaymentIntent's client secret (`pi_…_secret_…`); null when the SDK gave none. */
  clientSecret: string | null;
  /** The sale's key (hex), which its records are made with. */
  saleKey: string;
  /** The sale's amount, as it was typed: minor units with their digits, and its currency. */
  minor: number;
  digits: number;
  currency: string;
  /** The sale's note ("" without). */
  note: string;
  /** When the payment was sent, Unix milliseconds. */
  sentAt: number;
  /** Whether it was a test key's (simulated): recorded in the staging app's history only then. */
  test: boolean;
};

export const PENDING_BANK_CARD_VERSION = 1;

const PAYMENT_INTENT_ID = /^pi_[A-Za-z0-9]+$/;
const CLIENT_SECRET = /^pi_[A-Za-z0-9]+_secret_[A-Za-z0-9]+$/;

export function isClientSecret(value: unknown): value is string {
  return typeof value === "string" && value.length <= 200 && CLIENT_SECRET.test(value);
}

export function isPaymentIntentId(value: unknown): value is string {
  return typeof value === "string" && value.length <= 100 && PAYMENT_INTENT_ID.test(value);
}

/** The PaymentIntent's id of its client secret (`pi_…`). */
export function paymentIntentIdOf(clientSecret: string): string {
  return clientSecret.slice(0, clientSecret.indexOf("_secret_"));
}

export function parsePendingBankCardPayment(value: unknown): PendingBankCardPayment | null {
  if (value === null || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  const id = v.paymentIntentId;
  const secret = v.clientSecret;
  if (
    v.version !== PENDING_BANK_CARD_VERSION ||
    typeof v.account !== "string" ||
    !ACCOUNT.test(v.account) ||
    typeof v.link !== "string" ||
    !/^[0-9a-f]{64}$/.test(v.link) ||
    (id !== null && !isPaymentIntentId(id)) ||
    (secret !== null && !isClientSecret(secret)) ||
    // The secret is its PaymentIntent's.
    (id !== null && secret !== null && paymentIntentIdOf(secret) !== id) ||
    typeof v.saleKey !== "string" ||
    !/^[0-9a-f]{64}$/.test(v.saleKey) ||
    !Number.isSafeInteger(v.minor) ||
    (v.minor as number) <= 0 ||
    !Number.isSafeInteger(v.digits) ||
    (v.digits as number) < 0 ||
    (v.digits as number) > 4 ||
    typeof v.currency !== "string" ||
    !/^[A-Z]{3}$/.test(v.currency) ||
    typeof v.note !== "string" ||
    !Number.isSafeInteger(v.sentAt) ||
    typeof v.test !== "boolean"
  ) {
    return null;
  }
  return {
    version: PENDING_BANK_CARD_VERSION,
    account: v.account,
    link: v.link,
    paymentIntentId: id,
    clientSecret: secret,
    saleKey: v.saleKey,
    minor: v.minor as number,
    digits: v.digits as number,
    currency: v.currency,
    note: v.note,
    sentAt: v.sentAt as number,
    test: v.test
  };
}

/** Why Stripe refuses a phone for good (BankCardFailure, terminal.ts). */
export type DeviceRefusal = "modifiedSystem" | "unsupportedDevice";

/** Stripe's refusal of this phone, kept until its reader is ready. */
export type BankCardRefusalRecord = {
  /** Format of this record. A change of format needs a new version. */
  version: 1;
  reason: DeviceRefusal;
};

export const BANK_CARD_REFUSAL_VERSION = 1;

export function parseBankCardRefusal(value: unknown): BankCardRefusalRecord | null {
  if (value === null || typeof value !== "object") return null;
  const { version, reason } = value as Record<string, unknown>;
  if (version !== BANK_CARD_REFUSAL_VERSION) return null;
  if (reason !== "modifiedSystem" && reason !== "unsupportedDevice") return null;
  return { version: BANK_CARD_REFUSAL_VERSION, reason };
}
