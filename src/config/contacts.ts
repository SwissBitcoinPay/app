/*
 * The wallet's contacts ("Send"): the recipients the owner keeps, each with a name, an icon and a
 * colour of the lists below.
 */

/** Most contacts an account keeps: one record each on the relays, all read when "Send" opens. */
export const MAX_CONTACTS = 200;

/** Longest name of a contact, as the list shows it on one line. */
export const CONTACT_LABEL_MAX_LENGTH = 40;

/**
 * The icons a contact may have, by their stable ids (a contact's record names one: never rename
 * one). Each is a glyph of the design system (src/components/ui/Icon.tsx) of the same name.
 */
export const CONTACT_ICONS = [
  "user",
  "users",
  "store",
  "building",
  "house",
  "briefcase",
  "wallet",
  "piggy-bank",
  "shield-halved",
  "mug-hot",
  "truck",
  "heart"
] as const;

export type ContactIcon = (typeof CONTACT_ICONS)[number];

/**
 * The colours a contact may have, by their stable ids (a contact's record names one: never rename
 * one); their values are the theme's (ContactBadge).
 */
export const CONTACT_COLORS = [
  "orange",
  "copper",
  "bordeaux",
  "plum",
  "night",
  "lagoon",
  "fir",
  "slate"
] as const;

export type ContactColor = (typeof CONTACT_COLORS)[number];

/** What a contact of an unknown icon or colour (a newer app's) shows. */
export const DEFAULT_CONTACT_ICON: ContactIcon = "user";
export const DEFAULT_CONTACT_COLOR: ContactColor = "night";

/*
 * The first unused address of an extended public key, looked for once, when its contact is created
 * or its key changes (src/features/contacts/extended-key-scan.ts), on the device's explorer at the
 * app's pace (src/features/onchain/scan-pace.ts).
 */

/** Addresses read at once. */
export const CONTACT_SCAN_CONCURRENCY = 4;

/** Unused addresses in a row after which the look ends (BIP-44's gap limit). */
export const CONTACT_GAP_LIMIT = 20;

/** Most addresses read: a key used more than this is refused. */
export const CONTACT_MAX_SCAN_ADDRESSES = 5000;

/** How long a look that did not end is taken up where it stopped, for the same key and format. */
export const CONTACT_SCAN_RESUME_MS = 30 * 60_000;

/** A note of a sending to a contact no majority took is published again after this. */
export const CONTACT_PAYMENT_RETRY_MS = 60_000;
