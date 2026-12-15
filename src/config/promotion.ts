/**
 * "Promote my business for free" ("Settings › Promotion", src/features/promotion/): the address the
 * merchant's mail goes to. The app sends nothing itself: the merchant's own mail app does, from the
 * business's address, which is what shows that the sender speaks for the business.
 */
export const PROMOTION_EMAIL = "hello@sattle.me";

/**
 * The subject's first word, the same in every language: what sorts these mails from the others
 * received at PROMOTION_EMAIL. Never translated, never changed without the mail's reader.
 */
export const PROMOTION_SUBJECT_TAG = "[Promotion]";

/**
 * BTC Map's map in its "add a place" mode (btcmap.org, `placementEntryUrl("nav")` in its page's
 * code): the merchant places its business there, then fills in BTC Map's own form. Nothing can be
 * filled in from the link, and the app sends BTC Map nothing but the opening of this page. An
 * outside page: to follow it if BTC Map moves it.
 */
export const BTC_MAP_ADD_URL = "https://btcmap.org/map?add=nav";

/** The longest business name: as long as the account's (BUSINESS_NAME_MAX_LENGTH). */
export const PROMOTION_NAME_MAX_LENGTH = 60;

/** The longest website, as typed (a scheme added when it has none). */
export const PROMOTION_WEBSITE_MAX_LENGTH = 100;

/** The longest X or Instagram account as typed: a profile's link pasted, not only the handle. */
export const PROMOTION_HANDLE_MAX_LENGTH = 100;
