/**
 * The names a page and the fakes of a payment link's bank card (./card-link.ts, ./stripe-api.ts,
 * ./pos-options.ts) share on `globalThis`. Apart, without any import: the modules those three take
 * the place of import one another.
 */

/** Where a page asks, with true before the app loads, for payment links that take a bank card. */
export const CARD_LINK = "__sattleStoreScreenshotsCardLink";
/** Where a page finds the secret of its last link's return from Stripe. */
export const CARD_LINK_RETURN = "__sattleStoreScreenshotsCardLinkReturn";
/** Where a page says, with true, that the link was paid at Stripe. */
export const CARD_LINK_PAID = "__sattleStoreScreenshotsCardLinkPaid";
