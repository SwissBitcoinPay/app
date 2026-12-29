/**
 * The bank card of a payment link (src/features/payment-link/card-link.ts) in the store screenshots'
 * web build only (./metro.config.js swaps it in): the app's own module, but on a page that sets
 * CARD_LINK to true before the app loads. The fictitious business has no Stripe account; on such a
 * page its links take a card (./pos-options.ts), on a Stripe page that does not exist, read as
 * ./stripe-api.ts tells. The secret Stripe would bring the payer back with is left in
 * CARD_LINK_RETURN: `/pay?card=<secret>` is their return. Nothing reaches Stripe.
 * Without that ask, the app's own answer: no card on the web, where no Stripe account is linked.
 */
import * as App from "../../src/features/payment-link/card-link";
import { newCardReturn } from "../../src/lib/payment-link/card-announcement";

import { CARD_LINK, CARD_LINK_RETURN } from "./card-link-names";

export * from "../../src/features/payment-link/card-link";

const scope = globalThis as Record<string, unknown>;

export const cardOfferOf: typeof App.cardOfferOf = async (profile, sale) => {
  if (scope[CARD_LINK] !== true) return App.cardOfferOf(profile, sale);
  const { secret, back } = newCardReturn();
  scope[CARD_LINK_RETURN] = secret;
  return {
    card: {
      url: "https://buy.stripe.com/storeScreenshots",
      id: "plink_storeScreenshots",
      back
    },
    missing: null
  };
};

/** A placeholder, never in the form of a Stripe key. */
export const stripeKeyOf: typeof App.stripeKeyOf = async (profile) =>
  scope[CARD_LINK] === true ? "store-screenshots-placeholder" : App.stripeKeyOf(profile);
