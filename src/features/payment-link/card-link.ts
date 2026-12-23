import type { TFunction } from "i18next";

import { getPaymentLinkOrigin } from "@/config/payment-links";
import { getAccountSettings, getAccountWalletId } from "@/features/account/session";
import { loadDeviceBankCardLink } from "@/features/tap-to-pay/device-link";
import { testBankCardSalesRecorded } from "@/features/tap-to-pay/sale-record";
import { logStripeFailure } from "@/features/tap-to-pay/stripe-failure";
import { loadPosOptions } from "@/features/terminal/options";
import { newCardReturn } from "@/lib/payment-link/card-announcement";
import type { LinkCard, LinkFiat } from "@/lib/payment-link/payload";
import { SATS_CURRENCY } from "@/lib/sats";
import { isTestKey } from "@/lib/tap-to-pay/key";
import { createPaymentLink, StripeApiError } from "@/lib/tap-to-pay/stripe-api";
import { stripeAmountOf } from "@/lib/tap-to-pay/terminal";
import { ownerProfile, type TerminalProfile } from "@/lib/terminal/model";

/*
 * The bank card of a payment link the business makes ("Bank card on payment links"): a Payment
 * Link of its own Stripe account, made by the device itself with the business's restricted key.
 * The payment link goes out without a card when Stripe gives none, and the merchant is told why.
 */

/** How long a payment link waits for Stripe before it goes out without a card. */
export const CARD_OFFER_TIMEOUT_MS = 6000;

/** Why a link that should take a bank card does not. */
export type CardMissing =
  /** Stripe did not answer in time. */
  | { reason: "unreachable" }
  /** The key was revoked, or lacks the permission on Payment Links. */
  | { reason: "key" }
  /** Stripe takes no such amount in its currency. */
  | { reason: "amount" }
  /** Stripe refused the request (below its least amount…), in its own words. */
  | { reason: "refused"; detail: string };

export type CardOffer = {
  /** The link's bank card, null without one. */
  card: LinkCard | null;
  /** Why not, for the merchant; null with a card, and when none was to be offered. */
  missing: CardMissing | null;
};

const NO_CARD: CardOffer = { card: null, missing: null };

/**
 * The Stripe key of `profile`'s business on this device, null without: the open account's when it
 * is the owner's, else the device's copy (device-link.ts).
 */
export async function stripeKeyOf(profile: TerminalProfile): Promise<string | null> {
  const owner = ownerProfile(profile);
  const settings = owner && owner.walletId === getAccountWalletId() ? getAccountSettings() : null;
  const link = settings ? settings.bankCard : await loadDeviceBankCardLink(profile);
  return link?.key ?? null;
}

function missingOf(error: unknown): CardMissing {
  if (!(error instanceof StripeApiError)) return { reason: "unreachable" };
  switch (error.code) {
    case "unknownKey":
    case "permission":
      return { reason: "key" };
    case "refused":
      return { reason: "refused", detail: (error.reason ?? error.message).replace(/\.$/, "") };
    default:
      return { reason: "unreachable" };
  }
}

/**
 * Makes the bank card of a new payment link of `fiat` for `profile`'s business, when its links take
 * one: never for a sale in sats, nor with a test key outside the staging app (its payments are
 * simulated). The payer reads `note` (else the business's name) on Stripe's page. Answers within
 * CARD_OFFER_TIMEOUT_MS. Never rejects.
 */
export async function cardOfferOf(
  profile: TerminalProfile & { businessName: string },
  { fiat, note }: { fiat: LinkFiat; note: string }
): Promise<CardOffer> {
  try {
    const origin = getPaymentLinkOrigin();
    if (origin === null || fiat.currency === SATS_CURRENCY) return NO_CARD;
    if (!(await loadPosOptions(profile)).cardLinks) return NO_CARD;
    const key = await stripeKeyOf(profile);
    if (key === null || (isTestKey(key) && !testBankCardSalesRecorded())) return NO_CARD;
    const amount = stripeAmountOf(fiat.minor, fiat.digits, fiat.currency);
    if (amount === null) return { card: null, missing: { reason: "amount" } };
    const { secret, back } = newCardReturn();
    const { id, url, livemode } = await createPaymentLink(
      { key, timeoutMs: CARD_OFFER_TIMEOUT_MS },
      {
        amount,
        currency: fiat.currency,
        name: note || profile.businessName,
        description: note,
        returnUrl: `${origin}/pay?card=${secret}`
      }
    );
    return { card: { url, id, back, ...(livemode ? {} : { test: true }) }, missing: null };
  } catch (error) {
    logStripeFailure("Adding the bank card to a payment link failed", error);
    return { card: null, missing: missingOf(error) };
  }
}

/** Why a link takes no bank card, as a part of a sentence ("Stripe did not answer"). */
export function cardMissingReason(missing: CardMissing, t: TFunction): string {
  return missing.reason === "refused"
    ? t("bankCard.links.missing.refused", { detail: missing.detail })
    : t(`bankCard.links.missing.${missing.reason}`);
}
