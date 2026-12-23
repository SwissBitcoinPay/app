/*
 * The wallet's contacts ("Send"): the recipients the owner keeps, each with a name, an icon (its
 * name's initial, a glyph or a hardware wallet's mark) and a colour of the lists below.
 */

/** Most contacts an account keeps: one record each on the relays, all read when "Send" opens. */
export const MAX_CONTACTS = 200;

/** Longest name of a contact, as the list shows it on one line. */
export const CONTACT_LABEL_MAX_LENGTH = 40;

/**
 * The glyphs a contact may have as its icon, by their stable ids (a contact's record names one:
 * never rename one). Each is a glyph of the design system (src/components/ui/Icon.tsx) of the same
 * name.
 */
export const CONTACT_GLYPHS = [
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

export type ContactGlyph = (typeof CONTACT_GLYPHS)[number];

/**
 * The hardware wallets whose mark a contact may have as its icon (HardwareWalletMark), by their
 * stable ids (a contact's record names one: never rename one).
 */
export const CONTACT_BRANDS = [
  "ledger",
  "bitbox",
  "trezor",
  "jade",
  "coldcard",
  "seedsigner"
] as const;

export type ContactBrand = (typeof CONTACT_BRANDS)[number];

/** The icons a contact may have besides its initial, in the order they are offered. */
export const CONTACT_ICONS = [...CONTACT_GLYPHS, ...CONTACT_BRANDS] as const;

/** The icon that is no drawing: the first letter of the contact's name (ContactBadge). A stable id. */
export const CONTACT_INITIAL_ICON = "initial";

export type ContactIcon = ContactGlyph | ContactBrand | typeof CONTACT_INITIAL_ICON;

/**
 * The colours a contact may have, by their stable ids (a contact's record names one: never rename
 * one), in the order they are offered (around the hue wheel); their values are ContactBadge's.
 */
export const CONTACT_COLORS = [
  "orange",
  "copper",
  "red",
  "bordeaux",
  "raspberry",
  "orchid",
  "plum",
  "indigo",
  "blue",
  "night",
  "ocean",
  "lagoon",
  "green",
  "fir",
  "grass",
  "slate"
] as const;

export type ContactColor = (typeof CONTACT_COLORS)[number];

/** A new contact's icon, and what a contact of an unknown icon or colour (a newer app's) shows. */
export const DEFAULT_CONTACT_ICON: ContactIcon = CONTACT_INITIAL_ICON;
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

/**
 * The waits before a failed look is tried again while its editor is open, one more at each failure
 * in a row, the last one then for good; back to the first once a try read further than the one
 * before it.
 */
export const CONTACT_SCAN_RETRY_DELAYS_MS = [5_000, 10_000, 20_000, 30_000, 60_000] as const;

/** A note of a sending to a contact no majority took is published again after this. */
export const CONTACT_PAYMENT_RETRY_MS = 60_000;
