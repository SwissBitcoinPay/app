import { MEMBER_NAME_MAX_LENGTH } from "@/config/team";
import { sameSupportContact, supportContactFields } from "@/lib/contact/support-contact";
import { lightningAddressUrl } from "@/lib/lightning/lnurl";
import {
  parseImageView,
  parseOptionalImageRef,
  sameImageRef,
  type ImageRef
} from "@/lib/media/image";

/**
 * Per relay, connection included: `waiting` when a screen waits for the answer (joining), else
 * `background`. Some relays take several seconds (see RELAY_TIMEOUT_MS of the settings backups).
 */
export const TEAM_TIMEOUT_MS = { waiting: 8000, background: 15000 } as const;

export function isPublicKey(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

/** A member's name: filled, at most MEMBER_NAME_MAX_LENGTH characters. */
export function isName(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "" && value.length <= MEMBER_NAME_MAX_LENGTH;
}

export function isUnixSeconds(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

/** What a member's device takes payments with: the business's public details. */
export type TeamProfile = {
  businessName: string;
  /** LUD-16 address of the owner's wallet on the Breez LNURL server. */
  lightningAddress: string;
  /** ISO 4217: the currency the keypad counts in. */
  currency: string;
  /**
   * Whether the point of sale's invoices also offer an on-chain address (the owner's
   * `onchainPayments`); always true in an assistant's channel (owner.ts activeChannel).
   */
  onchain: boolean;
  /**
   * The business's avatar (the owner's `logo`, src/lib/media/image.ts), null for its initials.
   * Named `logo`: the name is published.
   */
  logo: ImageRef | null;
  /**
   * The view of the business's full logo (encodeImageView: never its reference, which would let
   * its holder publish at its address), which the point of sale shows on its code and puts in its
   * payment links, and an integration's server may copy into its checkout records (checkout-spec,
   * SPEC.md §14). Absent without one. An optional field: apps and servers before then ignore it,
   * no new version.
   */
  fullLogo?: string;
  /** The view of the full logo's light version, for a dark background; only with `fullLogo`. */
  fullLogoOnDark?: string;
  /**
   * How to reach the business (src/lib/contact/support-contact.ts), which the point of sale puts in
   * its payment links. Each absent without one: optional fields, as `fullLogo`.
   */
  supportEmail?: string;
  supportWebsite?: string;
};

export function parseTeamProfile(value: unknown): TeamProfile | null {
  if (value === null || typeof value !== "object") return null;
  const p = value as Record<string, unknown>;
  if (
    typeof p.businessName !== "string" ||
    p.businessName.trim() === "" ||
    p.businessName.length > 200 ||
    typeof p.lightningAddress !== "string" ||
    lightningAddressUrl(p.lightningAddress) === null ||
    typeof p.currency !== "string" ||
    !/^[A-Z]{3}$/.test(p.currency) ||
    typeof p.onchain !== "boolean"
  ) {
    return null;
  }
  const logo = parseOptionalImageRef(p.logo);
  if (logo === undefined) return null;
  // Absent or invalid: no full logo, and the profile stays valid; a light version alone is none.
  const fullLogo = parseImageView(p.fullLogo) ? (p.fullLogo as string) : null;
  const fullLogoOnDark =
    fullLogo !== null && parseImageView(p.fullLogoOnDark) ? (p.fullLogoOnDark as string) : null;
  return {
    businessName: p.businessName,
    lightningAddress: p.lightningAddress,
    currency: p.currency,
    onchain: p.onchain,
    logo,
    ...(fullLogo !== null ? { fullLogo } : {}),
    ...(fullLogoOnDark !== null ? { fullLogoOnDark } : {}),
    // One absent or not valid: none, and the profile stays valid.
    ...supportContactFields(p)
  };
}

export function sameTeamProfile(a: TeamProfile, b: TeamProfile): boolean {
  return (
    a.businessName === b.businessName &&
    a.lightningAddress === b.lightningAddress &&
    a.currency === b.currency &&
    a.onchain === b.onchain &&
    sameImageRef(a.logo, b.logo) &&
    (a.fullLogo ?? null) === (b.fullLogo ?? null) &&
    (a.fullLogoOnDark ?? null) === (b.fullLogoOnDark ?? null) &&
    sameSupportContact(a, b)
  );
}
