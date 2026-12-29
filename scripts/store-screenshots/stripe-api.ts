/**
 * Stripe's REST API (src/lib/tap-to-pay/stripe-api.ts) in the store screenshots' web build only
 * (./metro.config.js swaps it in): the app's own module, but on a page that asks for payment links
 * that take a bank card (CARD_LINK), where a Payment Link is read, and closed, without Stripe: paid
 * once the page says so (CARD_LINK_PAID), unpaid until then.
 * Without that ask, the app's own calls.
 */
import * as App from "../../src/lib/tap-to-pay/stripe-api";

import { CARD_LINK, CARD_LINK_PAID } from "./card-link-names";

export * from "../../src/lib/tap-to-pay/stripe-api";

const scope = globalThis as Record<string, unknown>;

/** The link as Stripe would tell it. */
const link = (): App.StripePaymentLink => ({
  active: true,
  livemode: true,
  completed: scope[CARD_LINK_PAID] === true ? 1 : 0
});

export const getPaymentLink: typeof App.getPaymentLink = async (stripe, id) =>
  scope[CARD_LINK] === true ? link() : App.getPaymentLink(stripe, id);

export const closePaymentLink: typeof App.closePaymentLink = async (stripe, id) =>
  scope[CARD_LINK] === true ? link() : App.closePaymentLink(stripe, id);
