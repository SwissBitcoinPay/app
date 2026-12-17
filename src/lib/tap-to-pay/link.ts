import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";

import { isStripeKey } from "./key";

/*
 * The link of a business to its Stripe account (docs/bank-card-payments.md): the restricted key,
 * and the Terminal location its payments are taken under, whose country fixes their currency. The
 * owner's settings hold it (MerchantSettings.bankCard, with whether the employees take bank cards
 * too), the employees' channels a copy (TeamChannel.bankCard), and each device that takes bank
 * cards its own (store.ts).
 */

export type BankCardLink = {
  /** The restricted key (key.ts). */
  key: string;
  /** Stripe's id of the location (`tml_…`). */
  locationId: string;
  /** The location's name, as Stripe gave it when it was chosen. */
  locationName: string;
  /** ISO 3166-1 alpha-2, upper case: the location's country, hence the account's. */
  country: string;
};

/** The owner's setting: the link, and whether the employees' devices take bank cards too. */
export type BankCardSetting = BankCardLink & { team: boolean };

/** Longest location name kept: Stripe's display names are short, a longer one is refused. */
export const MAX_LOCATION_NAME_LENGTH = 200;

const LOCATION_ID = /^tml_[A-Za-z0-9]{1,64}$/;
const COUNTRY = /^[A-Z]{2}$/;

const LINK_FIELDS = ["key", "locationId", "locationName", "country"] as const;

export function isLocationId(value: unknown): value is string {
  return typeof value === "string" && LOCATION_ID.test(value);
}

export function isLocationName(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim() !== "" &&
    value.length <= MAX_LOCATION_NAME_LENGTH &&
    // No control character: it is shown as it is.
    ![...value].some((char) => char.charCodeAt(0) < 0x20 || char.charCodeAt(0) === 0x7f)
  );
}

function isLinkFields(v: Record<string, unknown>): boolean {
  return (
    isStripeKey(v.key) &&
    isLocationId(v.locationId) &&
    isLocationName(v.locationName) &&
    typeof v.country === "string" &&
    COUNTRY.test(v.country)
  );
}

/** A link, its fields only and each valid; null otherwise. */
export function parseBankCardLink(value: unknown): BankCardLink | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (Object.keys(v).length !== LINK_FIELDS.length || !isLinkFields(v)) return null;
  return {
    key: v.key as string,
    locationId: v.locationId as string,
    locationName: v.locationName as string,
    country: v.country as string
  };
}

/** Whether `value` is the owner's setting exactly: the link's fields and `team`, nothing else. */
export function isBankCardSetting(value: unknown): value is BankCardSetting {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return (
    Object.keys(v).length === LINK_FIELDS.length + 1 &&
    isLinkFields(v) &&
    typeof v.team === "boolean"
  );
}

/** The link of a setting, without `team`. */
export function linkOf(setting: BankCardSetting): BankCardLink {
  return {
    key: setting.key,
    locationId: setting.locationId,
    locationName: setting.locationName,
    country: setting.country
  };
}

export function sameBankCardLink(a: BankCardLink | null, b: BankCardLink | null): boolean {
  if (a === null || b === null) return a === b;
  return LINK_FIELDS.every((field) => a[field] === b[field]);
}

/**
 * What tells a link from another without its key: SHA-256 of its key and its location (hex), kept
 * with a payment left without Stripe's answer (store-format.ts) to tell whether the device still
 * takes payments with the link it was made with.
 */
export function bankCardLinkId(link: Pick<BankCardLink, "key" | "locationId">): string {
  return bytesToHex(sha256(utf8ToBytes(`${link.key}\n${link.locationId}`)));
}
