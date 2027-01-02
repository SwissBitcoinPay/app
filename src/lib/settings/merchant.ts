import { MAX_VAT_BASIS_POINTS } from "@/config/invoices";
import { MAX_OWNER_DEVICES } from "@/config/team";
import { parseSupportEmail, parseSupportWebsite } from "@/lib/contact/support-contact";
import { isDomain } from "@/lib/domain-proof/domain";
import { readPayeeMetadata } from "@/lib/lightning/metadata";
import { parseBitcoinNode, type BitcoinNode } from "@/lib/onchain/node";
import { toleranceOf } from "@/lib/onchain/tolerance";
import {
  imageViewOf,
  parseOptionalImageRef,
  type ImageRef,
  type ImageView
} from "@/lib/media/image";
import { parseRelayList } from "@/lib/relays/list";
import { isBankCardSetting, type BankCardSetting } from "@/lib/tap-to-pay/link";
import { isSavedMemberships, type SavedMembership } from "@/lib/team/saved-membership";

/**
 * The sign-up steps after the passkey (the screens of src/app/onboarding/), in path order. An
 * unfinished sign-up resumes at the step it saved.
 */
export const SIGN_UP_STEPS = ["usage", "split", "bank", "card"] as const;

export type SignUpStep = (typeof SIGN_UP_STEPS)[number];

/**
 * What the account is for, chosen on the welcome screen ("Create my account", "A BoltCard");
 * an account of an earlier version chose it on its usage step.
 */
export type AccountUsage = "merchant" | "card";

/**
 * The state of an account: what the merchant chose at sign-up, and how far the sign-up went. Saved
 * on the device as soon as the account is created, then at each step,
 * one file per wallet (see store.ts), and backed up encrypted on Nostr relays (src/lib/backup/).
 * No account API for these.
 */
export type MerchantSettings = {
  /**
   * Format version of the stored file. This one is read, and 26 to 12 converted to it
   * (`parseMerchantSettings`: the contact for the customers, the employee's profiles kept, the
   * cards held, the verified domain, the business's full logo, the
   * passkey's user handle, the bank details dropped, the recovery phrase's check, the split's
   * start and the v2 wallet's transfers, the Bitcoin node and the product lookup, the business's
   * address and numbers); settings of an older format are invalid (no data of before is kept),
   * those of a newer one are never replaced.
   */
  version: 27;
  /**
   * Last change, in Unix seconds, strictly increasing (`touchSettings`): the newest of the device's
   * copy and the backup wins.
   */
  updatedAt: number;
  /**
   * The step an unfinished sign-up resumes at, or "done" once "Start accepting payments" saved it,
   * or the card's pairing ended (the card holder gets this app).
   */
  signUp: SignUpStep | "done";
  /**
   * Generated when the account is created (`businessName()`), then changed in "Settings". Its
   * employees' devices get it in their channel.
   */
  businessName: string;
  /** null until chosen (src/app/index.tsx; resumed as a merchant's: onboarding/steps.ts). */
  usage: AccountUsage | null;
  /** Share of each payment kept in bitcoin, integer 0–100. */
  bitcoinPercent: number;
  /**
   * ISO 4217 code of the fiat share, detected when the account is created (the device is not asked
   * again), or picked on the split screen during the sign-up or in "Settings" ("Split").
   */
  payoutCurrency: string;
  /**
   * ISO 4217 code of the point of sale ("Reference currency"): the payout currency at sign-up,
   * then changed in "Settings". Its employees' devices get it in their channel.
   */
  displayCurrency: string;
  /**
   * ISO 3166-1 alpha-2 code of the country detected with the payout currency (see detectCountry):
   * the country of residence until the merchant picks one. null when nothing told it.
   */
  detectedCountry: string | null;
  /**
   * Where the fiat share is wired: the id of the Mt Pelerin bank account its sale goes to
   * (`beneficiary_id`), an opaque reference. The account's IBAN, holder
   * and address are Mt Pelerin's, read from its API whenever shown, never kept by the app, on a
   * device or the relays (format 18: format 17's bank details are dropped). Saved by "Start
   * accepting payments" and "Settings › Bank account": null during the
   * sign-up and at 100 % bitcoin; with a fiat share, null only for an account of format 17, whose
   * account is to choose again (its split's sale then goes to its first account in the payout
   * currency, SalePage.tsx `saleAccount`).
   */
  payoutAccountId: string | null;
  /**
   * Whether the point of sale also offers an on-chain address ("On-chain payments" of "Settings":
   * "Accepted at the point of sale, on top of Lightning" / "Lightning only at the point of sale"),
   * on the owner's devices and the employees' (their channel carries it,
   * src/lib/team/channel.ts). The point of sale's only: the
   * invoices, the owner's and the assistants', and the integrations' orders offer on-chain
   * whatever it says. True for a new account. Changed in "Settings".
   */
  onchainPayments: boolean;
  /**
   * The account's Nostr relays: its backups, its employees' records and
   * channels, its payment links and its registry go there, on all its devices (each keeps them as
   * its own list, src/features/relays/device-relays.ts). Chosen at sign-up from the device's list,
   * then in "Settings", without any transition (the change is refused while a sale is not final,
   * src/features/team/unsettled.ts). Moved by itself at the account's opening when it holds a relay
   * sattle.me retired or is FORMER_DEFAULT_RELAYS exactly (updatedRelays,
   * src/lib/relays/retired.ts): its order tells that list, never changed, from the same relays the
   * merchant chose (chosenRelays), without a field of its own that older versions could not read.
   */
  relays: string[];
  /**
   * The business's avatar ("Avatar" of "Settings": a square image drawn round, in the app only;
   * src/lib/media/image.ts), null for the initials. Named `logo` in every format: the name is
   * persisted.
   */
  logo: ImageRef | null;
  /**
   * The business's full logo ("Logo" of "Settings"): a PNG of its own proportions, shown to its
   * customers (the point of sale's code, the payment links' page, the invoices' PDF); null without
   * one. Format 20, null for an account of before.
   */
  fullLogo: ImageRef | null;
  /**
   * The full logo's light version, drawn on a dark background (the customer's screen in its dark
   * theme), a PNG as `fullLogo`; null without one. Written only with a `fullLogo` (changeFullLogo
   * of src/features/settings/account-settings.ts); one read without it is ignored
   * (`shownFullLogoOnDark`). Format 20, null for an account of before.
   */
  fullLogoOnDark: ImageRef | null;
  /**
   * The business's postal address ("Business address" of "Settings"), written under its name on
   * its invoices' PDF; null until a field of it is typed.
   * Format 14.
   */
  businessAddress: BusinessAddress | null;
  /**
   * The business's identification number ("UID number" in Switzerland, "SIRET number" in
   * France…: src/features/invoices/business-details.ts names it by the business's country), as
   * typed (trimmed), "" when none; written on its invoices. Format 14.
   */
  companyNumber: string;
  /** The business's VAT number, as `companyNumber` ("VAT number", "USt-IdNr."…). Format 14. */
  vatNumber: string;
  /**
   * The owner's own devices that took payments for the account, in the
   * order they were added: each publishes its sales and payment links as an employee does, under
   * keys derived from its id (src/lib/team/keys.ts), so that the owner sees, from any of its
   * devices, whether a sale of the business is not final yet. At most MAX_OWNER_DEVICES.
   */
  devices: OwnerDevice[];
  /**
   * The VAT rate an invoice's lines start with ("New invoice"), in
   * basis points (810: 8.1 %), changed in "Settings"; null until then: the standard rate of the
   * country the account was created in (`detectedCountry`, standardVatRate of
   * src/config/invoices.ts). The rest of an invoice is not kept from one to the next.
   */
  vatRate: number | null;
  /**
   * The tolerance of on-chain underpayments ("Underpayment tolerance",
   * src/lib/onchain/tolerance.ts), in basis points from 0 (none) to
   * MAX_ONCHAIN_TOLERANCE: a sale paid on-chain short of its amount by no more than it is paid,
   * at the owner's point of sale, its employees' (their channel carries it) and its
   * integrations' (their channel too, checkout-spec SPEC.md §31). Changed in "Settings", by the
   * owner alone; a sale keeps the one of its creation. Sensitive: never shown to an employee nor
   * sent to a payer. 0 for a new account.
   */
  onchainTolerance: number;
  /**
   * The LUD-06 metadata the account's Lightning address served before each change of its
   * description (src/features/terminal/address-description.ts: the description follows the
   * business name), exactly as served,
   * oldest first, at most MAX_FORMER_ADDRESS_METADATA. An invoice's description hash is the
   * SHA-256 of the metadata of its time: an invoice made under a former name stays an invoice of
   * the merchant's address (checkDeclaredInvoice, src/lib/registry/registry.ts). Empty for a new
   * account.
   */
  formerAddressMetadata: string[];
  /**
   * The merchant's own Bitcoin node ("Bitcoin node" of "Settings", src/lib/onchain/node.ts), where
   * the owner's devices, the employees' and the
   * integrations' servers (their channels carry it) read the chain, and the account's wallet too;
   * null for mempool.space. Format 15, null for an account of before.
   */
  bitcoinNode: BitcoinNode | null;
  /**
   * Whether a product scanned into the catalogue is looked up on Open Food Facts for its name and
   * photo ("Look up scanned products"): the service gets
   * the barcode and the device's IP address. Format 15, true for an account of before (it always
   * did).
   */
  productLookup: boolean;
  /**
   * Since when (Unix seconds) `bitcoinPercent` applies to what the wallet receives: the account's
   * creation, then each change of the share (touchSettings), never earlier than the one before.
   * What came under a former share keeps it (`formerSplits`, splitAt). Format 16: for an account of
   * before, its last change of then (`updatedAt`), which no change of its share came after.
   */
  splitSince: number;
  /**
   * The shares that ended, the oldest first, each with since when it applied (as `splitSince`), at
   * most FORMER_SPLITS_MAX: what a payment pays in sattle.me's fees, and what of it is to sell,
   * follow the share of its time (splitAt). Kept from the end of a merchant's sign-up on
   * (touchSettings). Format 26, none known for an account of before.
   */
  formerSplits: FormerSplit[];
  /**
   * How the share to convert is sold (src/features/sell/): "auto", by itself when the owner unlocks
   * the app; "manual", each sale accepted in "Wallet"; "unset", as "manual" until the owner
   * answers the question asked once. Format 26: "unset" for a merchant of before who converts a
   * share, "auto" for any other account.
   */
  saleMode: SaleMode;
  /**
   * What was to be sold and is kept in bitcoin instead ("Keep in bitcoin"), the oldest first, at
   * most SPLIT_RELEASES_MAX: the receipts of `]since ; through]` that no sale covers
   * (src/lib/fees/sale-windows.ts), kept since `at`. Format 26: for a merchant of before, what the
   * changes of its share had left unsold, up to its last one.
   */
  splitReleases: SplitRelease[];
  /**
   * The transactions that moved the v2 wallet's coins to this account's wallet (lowercase hex,
   * src/features/migration/transfer.ts), the oldest first, at most MAX_LEGACY_TRANSFERS: the
   * split's sale never counts them, on any of the owner's devices. Format 16, none for an account
   * of before.
   */
  legacyTransfers: string[];
  /**
   * The yearly check of the recovery phrase (src/features/recovery-check/): once the owner's app
   * has seen the account keep more than its threshold, its owner types the 12 words back every
   * year, or the account takes no new payment. Format 17, nothing done nor due for an account of
   * before.
   */
  recoveryCheck: RecoveryCheck;
  /**
   * The user handle (WebAuthn `user.id`) of the passkey that created the account, in lowercase
   * hex: the platforms' Signal API names a passkey by it, to rename it after the business
   * ("Business name", src/lib/breez/passkey-signal.ts). The Breez SDK draws it at random when it
   * creates the passkey and gives it then only (a login's assertion does not return it): null for
   * an account of before format 19, and for an account a login started (one deleted, then
   * started again with its passkey), until "Business name" reads it with a prompt of that passkey
   * (src/features/account/passkey-name.ts). Format 19.
   */
  passkeyUserHandle: string | null;
  /**
   * The business's domain ("Verified domain" of "Settings", src/lib/domain-proof/): the payers'
   * pages and the point of sale show it by the QR code while its DNS record holds the proof. The
   * relays hold a copy of it, signed for the payers' pages (the claim, records.ts), published
   * again whenever it differs (src/features/domain-proof/owner.ts). Null when none. Format 21,
   * none for an account of before.
   */
  domain: SettingsDomain | null;
  /**
   * Whether the merchant said they also hold cards: "Both" of the migration's choice
   * (src/app/migration/choice.tsx). Once their account is set up, "Add a card" opens
   * (src/app/migration/done.tsx, useAccountSetup).
   * Never written for a card holder's account. Format 22, false for an account of before.
   */
  withCards: boolean;
  /**
   * The employee's profiles its owner holds on a device (src/lib/team/saved-membership.ts), at most
   * MAX_SAVED_MEMBERSHIPS, a team once: opened again from "Settings" on another device, or after
   * "Log out", without a new invitation (src/features/profiles/memberships.ts). Format 23, none
   * for an account of before.
   */
  memberships: SavedMembership[];
  /**
   * "Bank card" (src/features/tap-to-pay/): the business's Stripe account, linked by its restricted
   * key and a Terminal location (src/lib/tap-to-pay/link.ts), and whether the employees' devices
   * take bank cards too (their channels carry the link then). Null when not linked. Format 24,
   * none for an account of before.
   */
  bankCard: BankCardSetting | null;
  /**
   * "Bank card on payment links": whether the payment links made from then on (the point of sale's,
   * the invoices') also take a bank card, on Stripe's page (src/features/payment-link/card-link.ts).
   * Never without Stripe linked. Format 25, off for an account of before.
   */
  bankCardLinks: boolean;
  /**
   * The email address the business gives its customers ("Contact for your customers" of
   * "Settings", src/lib/contact/support-contact.ts), which every payment page shows, and the page of
   * the payment links made from then on; "" when none. Format 27, none for an account of before.
   */
  supportEmail: string;
  /** The website it gives them, as `supportEmail`, each without the other. Format 27. */
  supportWebsite: string;
};

/** A share kept in bitcoin that ended (`MerchantSettings.formerSplits`). */
export type FormerSplit = {
  /** Unix seconds: it applied to what came after it, up to the next one's. */
  since: number;
  bitcoinPercent: number;
};

/** How the share to convert is sold (`MerchantSettings.saleMode`). */
export type SaleMode = "auto" | "manual" | "unset";

/** Receipts kept in bitcoin instead of sold (`MerchantSettings.splitReleases`), Unix seconds. */
export type SplitRelease = { since: number; through: number; at: number };

/** The shares of an account over time, and what it kept in bitcoin instead of selling it. */
export type AccountSplits = Pick<
  MerchantSettings,
  "bitcoinPercent" | "splitSince" | "formerSplits" | "splitReleases"
>;

/** Shares that ended kept (`formerSplits`): the oldest go first. */
export const FORMER_SPLITS_MAX = 100;

/** Releases kept (`splitReleases`): the oldest go first. */
export const SPLIT_RELEASES_MAX = 100;

/**
 * Whether the account of `settings` has a wallet of its own: a merchant's, its sign-up done
 * (src/features/account/main-wallet.ts).
 */
export function settingsHaveMainWallet(
  settings: Pick<MerchantSettings, "signUp" | "usage">
): boolean {
  return settings.signUp === "done" && settings.usage === "merchant";
}

/** The business's domain (`MerchantSettings.domain`). */
export type SettingsDomain = {
  /** As parseDomain of src/lib/domain-proof/domain.ts gives it. */
  name: string;
  /**
   * Unix seconds: when one of the owner's devices first found its proof (its DNS record), since
   * the domain was set; null until then. Found once, a proof no longer found is a proof lost, not
   * one still to create.
   */
  provenAt: number | null;
};

/** Whether `value` is a SettingsDomain, its fields exactly. */
function isSettingsDomain(value: unknown): value is SettingsDomain {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const domain = value as Record<string, unknown>;
  return (
    Object.keys(domain).length === 2 &&
    isDomain(domain.name) &&
    (domain.provenAt === null || isUnixSeconds(domain.provenAt))
  );
}

/**
 * Whether `value` is a WebAuthn user handle as the settings keep it: 1 to 64 bytes (WebAuthn's
 * `user.id`), in lowercase hex.
 */
export function isPasskeyUserHandle(value: unknown): value is string {
  return typeof value === "string" && /^(?:[0-9a-f]{2}){1,64}$/.test(value);
}

/** The recovery phrase's check (`MerchantSettings.recoveryCheck`), in Unix seconds. */
export type RecoveryCheck = {
  /** When its owner last typed the 12 words back right, null never. */
  verifiedAt: number | null;
  /**
   * Since when a check is due (the account first seen keeping more than the threshold, its words
   * never checked or their year ending within 30 days), null when none is due: its 30 days count
   * from it.
   */
  dueSince: number | null;
  /**
   * Present once the owner's app has seen the account keep more than the threshold: the yearly
   * check applies from then on, whatever the account keeps afterwards (policy.ts
   * takingsSuspendedFrom). Every write keeps it once set. Absent: never seen so, no deadline.
   */
  aboveThresholdAt?: number;
};

/** No check done nor due: a new account's, and one of before format 17. */
export const NO_RECOVERY_CHECK: RecoveryCheck = { verifiedAt: null, dueSince: null };

/**
 * Transfers of the v2 wallet's coins kept (`legacyTransfers`): the oldest go first. A transfer is
 * one transaction that empties the v2 wallet, up to LEGACY_WALLET_MAX_INPUTS (500) of its coins at
 * once, never one per v2 sale: a wallet of hundreds of v2 sales migrates in one or two. Another
 * follows only when the v2 wallet is paid again after a migration (the v2 service's last payouts).
 */
export const MAX_LEGACY_TRANSFERS = 64;

/**
 * Former metadata kept (`formerAddressMetadata`): the oldest go first. An invoice is declared for a
 * sale of its own period (an hour), and a renamed business keeps the last ones.
 */
export const MAX_FORMER_ADDRESS_METADATA = 32;
/** Longest metadata kept: breez.tips serves a description of 255 characters at most. */
const MAX_ADDRESS_METADATA_LENGTH = 2048;

/** One of the owner's own devices (`MerchantSettings.devices`). */
export type OwnerDevice = {
  /** 32 hex digits, random: its secret, and so all its keys, derive from it (deviceSecret). */
  id: string;
  /** Unix seconds: when the account first opened on it. */
  addedAt: number;
};

/**
 * The business's postal address, each line typed on its own and saved as typed (trimmed), "" when
 * empty; `country` (ISO 3166-1 alpha-2) the account's detected country until another is picked,
 * null when none is known.
 */
export type BusinessAddress = {
  street: string;
  postalCode: string;
  city: string;
  country: string | null;
};

/** Longest line of the business's address: as long as an invoice recipient's. */
export const BUSINESS_ADDRESS_FIELD_MAX_LENGTH = 120;

/**
 * Longest company or VAT number: twice the longest known ("CHE-123.456.789 MWST", 20; a SIRET
 * typed with its spaces, 17), room for a register's name typed with it.
 */
export const BUSINESS_NUMBER_MAX_LENGTH = 40;

/** A change of the settings: `version` and `updatedAt` are never patched (see touchSettings). */
export type SettingsPatch = Partial<Omit<MerchantSettings, "version" | "updatedAt">>;

const CURRENCY_CODE = /^[A-Z]{3}$/;
const COUNTRY_CODE = /^[A-Z]{2}$/;

function isFilled(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

/** A Mt Pelerin id (src/lib/mtpelerin/guards.ts `id`): letters, digits and `-`, 128 at most. */
function isMtpId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9-]{1,128}$/.test(value);
}

function isAddressLine(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= BUSINESS_ADDRESS_FIELD_MAX_LENGTH &&
    value === value.trim()
  );
}

export function isBusinessNumber(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= BUSINESS_NUMBER_MAX_LENGTH &&
    value === value.trim()
  );
}

export function isBusinessAddress(value: unknown): value is BusinessAddress {
  if (typeof value !== "object" || value === null) return false;
  const address = value as Record<string, unknown>;
  return (
    isAddressLine(address.street) &&
    isAddressLine(address.postalCode) &&
    isAddressLine(address.city) &&
    (address.country === null ||
      (typeof address.country === "string" && COUNTRY_CODE.test(address.country)))
  );
}

function isOwnerDevice(value: unknown): value is OwnerDevice {
  if (typeof value !== "object" || value === null) return false;
  const device = value as Record<string, unknown>;
  return (
    typeof device.id === "string" &&
    /^[0-9a-f]{32}$/.test(device.id) &&
    isUnixSeconds(device.addedAt)
  );
}

function isOwnerDevices(value: unknown): value is OwnerDevice[] {
  return (
    Array.isArray(value) &&
    value.length <= MAX_OWNER_DEVICES &&
    value.every(isOwnerDevice) &&
    new Set(value.map((device: OwnerDevice) => device.id)).size === value.length
  );
}

function isUnixSeconds(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isPercent(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 100;
}

function isSignUp(value: unknown): value is MerchantSettings["signUp"] {
  return value === "done" || SIGN_UP_STEPS.some((step) => step === value);
}

/** Whether the step, the usage, the share and the bank account go together. */
function isConsistent(settings: MerchantSettings): boolean {
  const { signUp, usage, bitcoinPercent, payoutAccountId } = settings;
  switch (signUp) {
    case "done":
      // Either path (the card's too: its holder gets the same app, and may choose a split in
      // "Settings" later): a bank account only when part of each payment is paid out in fiat
      // (none for format 17's, whose account is to choose again: `payoutAccountId`).
      return usage !== null && (bitcoinPercent < 100 || payoutAccountId === null);
    case "usage":
      return payoutAccountId === null;
    case "split":
      return usage === "merchant" && payoutAccountId === null;
    case "bank":
      return usage === "merchant" && bitcoinPercent < 100 && payoutAccountId === null;
    case "card":
      return usage === "card" && payoutAccountId === null;
  }
}

/** Metadata a payee's address served (readPayeeMetadata), each once, at most the limit kept. */
function isFormerAddressMetadata(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length <= MAX_FORMER_ADDRESS_METADATA &&
    new Set(value).size === value.length &&
    value.every(
      (metadata) =>
        typeof metadata === "string" &&
        metadata.length <= MAX_ADDRESS_METADATA_LENGTH &&
        readPayeeMetadata(metadata) !== null
    )
  );
}

/** Transactions the migration made (`legacyTransfers`): ids in lowercase hex, each once. */
function isLegacyTransfers(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length <= MAX_LEGACY_TRANSFERS &&
    new Set(value).size === value.length &&
    value.every((txid) => typeof txid === "string" && /^[0-9a-f]{64}$/.test(txid))
  );
}

/** Whether `value` is an object of exactly the fields `names`. */
function hasFields(value: unknown, names: readonly string[]): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.keys(value).length === names.length &&
    names.every((name) => name in value)
  );
}

/** `formerSplits`: each since after the one before, all before the share in force. */
function isFormerSplits(value: unknown, splitSince: number): value is FormerSplit[] {
  return (
    Array.isArray(value) &&
    value.length <= FORMER_SPLITS_MAX &&
    value.every(
      (split: unknown, i) =>
        hasFields(split, ["since", "bitcoinPercent"]) &&
        isUnixSeconds(split.since) &&
        isPercent(split.bitcoinPercent) &&
        split.since < splitSince &&
        // Checked in order: the one before is a share.
        (i === 0 || (value[i - 1] as FormerSplit).since < split.since)
    )
  );
}

/** `splitReleases`: windows that do not overlap, the oldest first, each closed when it was made. */
function isSplitReleases(value: unknown): value is SplitRelease[] {
  return (
    Array.isArray(value) &&
    value.length <= SPLIT_RELEASES_MAX &&
    value.every(
      (release: unknown, i) =>
        hasFields(release, ["since", "through", "at"]) &&
        isUnixSeconds(release.since) &&
        isUnixSeconds(release.through) &&
        isUnixSeconds(release.at) &&
        release.since < release.through &&
        release.through <= release.at &&
        // Checked in order: the one before is a release.
        (i === 0 || (value[i - 1] as SplitRelease).through <= release.since)
    )
  );
}

function isSaleMode(value: unknown): value is SaleMode {
  return value === "auto" || value === "manual" || value === "unset";
}

/** Checks the settings before they are written, and what is read back (device, backup). */
export function isMerchantSettings(value: unknown): value is MerchantSettings {
  if (typeof value !== "object" || value === null) return false;
  const settings = value as Record<string, unknown>;
  const valid =
    settings.version === CURRENT_VERSION &&
    typeof settings.updatedAt === "number" &&
    Number.isSafeInteger(settings.updatedAt) &&
    settings.updatedAt >= 0 &&
    isSignUp(settings.signUp) &&
    isFilled(settings.businessName) &&
    (settings.usage === null || settings.usage === "merchant" || settings.usage === "card") &&
    isPercent(settings.bitcoinPercent) &&
    // The format only, not the list of src/config/payout-currencies.ts: a currency removed from it
    // later must not make saved settings unreadable.
    typeof settings.payoutCurrency === "string" &&
    CURRENCY_CODE.test(settings.payoutCurrency) &&
    typeof settings.displayCurrency === "string" &&
    CURRENCY_CODE.test(settings.displayCurrency) &&
    (settings.detectedCountry === null ||
      (typeof settings.detectedCountry === "string" &&
        COUNTRY_CODE.test(settings.detectedCountry))) &&
    (settings.payoutAccountId === null || isMtpId(settings.payoutAccountId)) &&
    // Never a bank account's details: Mt Pelerin's, read there.
    !("bank" in settings) &&
    typeof settings.onchainPayments === "boolean" &&
    parseRelayList(settings.relays) !== null &&
    parseOptionalImageRef(settings.logo) !== undefined &&
    parseOptionalImageRef(settings.fullLogo) !== undefined &&
    parseOptionalImageRef(settings.fullLogoOnDark) !== undefined &&
    (settings.businessAddress === null || isBusinessAddress(settings.businessAddress)) &&
    isBusinessNumber(settings.companyNumber) &&
    isBusinessNumber(settings.vatNumber) &&
    isOwnerDevices(settings.devices) &&
    (settings.vatRate === null ||
      (Number.isSafeInteger(settings.vatRate) &&
        (settings.vatRate as number) >= 0 &&
        (settings.vatRate as number) <= MAX_VAT_BASIS_POINTS)) &&
    // An integer of the tolerance's bounds: anything else (toleranceOf reads it as 0) is refused.
    typeof settings.onchainTolerance === "number" &&
    toleranceOf(settings.onchainTolerance) === settings.onchainTolerance &&
    isFormerAddressMetadata(settings.formerAddressMetadata) &&
    (settings.bitcoinNode === null || parseBitcoinNode(settings.bitcoinNode) !== null) &&
    typeof settings.productLookup === "boolean" &&
    isUnixSeconds(settings.splitSince) &&
    isFormerSplits(settings.formerSplits, settings.splitSince) &&
    isSaleMode(settings.saleMode) &&
    isSplitReleases(settings.splitReleases) &&
    isLegacyTransfers(settings.legacyTransfers) &&
    isRecoveryCheck(settings.recoveryCheck) &&
    (settings.passkeyUserHandle === null || isPasskeyUserHandle(settings.passkeyUserHandle)) &&
    (settings.domain === null || isSettingsDomain(settings.domain)) &&
    typeof settings.withCards === "boolean" &&
    isSavedMemberships(settings.memberships) &&
    (settings.bankCard === null || isBankCardSetting(settings.bankCard)) &&
    typeof settings.bankCardLinks === "boolean" &&
    (settings.bankCard !== null || !settings.bankCardLinks) &&
    (settings.supportEmail === "" || parseSupportEmail(settings.supportEmail) !== null) &&
    (settings.supportWebsite === "" || parseSupportWebsite(settings.supportWebsite) !== null);
  return valid && isConsistent(value as MerchantSettings);
}

/** Format of the settings this version of the app writes. */
const CURRENT_VERSION = 27;

/**
 * A RecoveryCheck: its times each null or Unix seconds, `aboveThresholdAt` Unix seconds or absent,
 * nothing else in it.
 */
function isRecoveryCheck(value: unknown): value is RecoveryCheck {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const check = value as Record<string, unknown>;
  const seen = "aboveThresholdAt" in check;
  return (
    Object.keys(check).length === (seen ? 3 : 2) &&
    (check.verifiedAt === null || isUnixSeconds(check.verifiedAt)) &&
    (check.dueSince === null || isUnixSeconds(check.dueSince)) &&
    (!seen || isUnixSeconds(check.aboveThresholdAt))
  );
}

/**
 * Settings of format 12 as format 13: format 13 only said the bank account's holder otherwise, and
 * format 18 keeps no bank details (fromFormat17). Anything else is left as it is, for the
 * validator to judge.
 */
function fromFormat12(value: Record<string, unknown>): Record<string, unknown> {
  return { ...value, version: 13 };
}

/**
 * Settings of format 13 as format 14: the same, without the business's address nor its numbers
 * (none typed then). Any of them in format 13 is none it ever wrote: refused; anything else, the
 * validator judges.
 */
function fromFormat13(value: Record<string, unknown>): Record<string, unknown> {
  return "businessAddress" in value || "companyNumber" in value || "vatNumber" in value
    ? { ...value, version: 14, businessAddress: undefined }
    : { ...value, version: 14, businessAddress: null, companyNumber: "", vatNumber: "" };
}

/**
 * Settings of format 14 as format 15: the same, with mempool.space as the explorer and the product
 * lookup on, as the app did then. Either of them in format 14 is none it ever wrote: refused;
 * anything else, the validator judges.
 */
function fromFormat14(value: Record<string, unknown>): Record<string, unknown> {
  return "bitcoinNode" in value || "productLookup" in value
    ? { ...value, version: 15, productLookup: undefined }
    : { ...value, version: 15, bitcoinNode: null, productLookup: true };
}

/**
 * Settings of format 15 as format 16: the same, the split counted from their last change (no
 * change of the share came after it) and no transfer of the v2 wallet's coins known. Either of
 * them in format 15 is none it ever wrote: refused; anything else, the validator judges.
 */
function fromFormat15(value: Record<string, unknown>): Record<string, unknown> {
  return "splitSince" in value || "legacyTransfers" in value
    ? { ...value, version: 16, splitSince: undefined }
    : { ...value, version: 16, splitSince: value.updatedAt, legacyTransfers: [] };
}

/**
 * Settings of format 16 as format 17: the same, no check of the recovery phrase done nor due. A
 * check in format 16 is none it ever wrote: refused; anything else, the validator judges.
 */
function fromFormat16(value: Record<string, unknown>): Record<string, unknown> {
  return "recoveryCheck" in value
    ? { ...value, version: 17, recoveryCheck: undefined }
    : { ...value, version: 17, recoveryCheck: { ...NO_RECOVERY_CHECK } };
}

/**
 * Settings of format 17 as format 18: the same without the bank details (`bank`: Mt Pelerin's
 * data is read from its API, never kept), and no Mt Pelerin account
 * chosen yet (`payoutAccountId`: the account is chosen again). An account in format 17 is none it
 * ever wrote: refused; anything else, the validator judges.
 */
function fromFormat17(value: Record<string, unknown>): Record<string, unknown> {
  const { bank: _bank, ...rest } = value;
  return "payoutAccountId" in value
    ? { ...rest, version: 18, payoutAccountId: undefined }
    : { ...rest, version: 18, payoutAccountId: null };
}

/**
 * Settings of format 18 as format 19: the same, the user handle of their passkey not known (the
 * app did not keep it). A user handle in format 18 is none it ever wrote: refused; anything else,
 * the validator judges.
 */
function fromFormat18(value: Record<string, unknown>): Record<string, unknown> {
  return "passkeyUserHandle" in value
    ? { ...value, version: 19, passkeyUserHandle: undefined }
    : { ...value, version: 19, passkeyUserHandle: null };
}

/**
 * Settings of format 19 as format 20: the same, without a full logo nor its light version (none
 * imported then). Either of them in format 19 is none it ever wrote: refused; anything else, the
 * validator judges.
 */
function fromFormat19(value: Record<string, unknown>): Record<string, unknown> {
  return "fullLogo" in value || "fullLogoOnDark" in value
    ? { ...value, version: 20, fullLogo: undefined }
    : { ...value, version: 20, fullLogo: null, fullLogoOnDark: null };
}

/**
 * The light version of the full logo the settings show: none without the full logo itself (a
 * version for the dark theme alone is never written, changeFullLogo; one read so is ignored).
 */
export function shownFullLogoOnDark(
  settings: Pick<MerchantSettings, "fullLogo" | "fullLogoOnDark">
): ImageRef | null {
  return settings.fullLogo === null ? null : settings.fullLogoOnDark;
}

/**
 * What the team's devices, the payment links and the integrations get of the full logo and of its
 * light version: their views (src/lib/media/image.ts), never their references, which would let
 * them publish at their addresses. The light version only with the logo (shownFullLogoOnDark).
 */
export function fullLogoViews(settings: Pick<MerchantSettings, "fullLogo" | "fullLogoOnDark">): {
  fullLogo: ImageView | null;
  fullLogoOnDark: ImageView | null;
} {
  const onDark = shownFullLogoOnDark(settings);
  return {
    fullLogo: settings.fullLogo ? imageViewOf(settings.fullLogo) : null,
    fullLogoOnDark: onDark ? imageViewOf(onDark) : null
  };
}

/**
 * Settings of format 20 as format 21: the same, without a verified domain. A domain in format 20
 * is none it ever wrote: refused; anything else, the validator judges.
 */
function fromFormat20(value: Record<string, unknown>): Record<string, unknown> {
  return "domain" in value
    ? { ...value, version: 21, domain: undefined }
    : { ...value, version: 21, domain: null };
}

/**
 * Settings of format 21 as format 22: the same, without cards said to be held. The flag in format
 * 21 is none it ever wrote: refused; anything else, the validator judges.
 */
function fromFormat21(value: Record<string, unknown>): Record<string, unknown> {
  return "withCards" in value
    ? { ...value, version: 22, withCards: undefined }
    : { ...value, version: 22, withCards: false };
}

/**
 * Settings of format 22 as format 23: the same, without an employee's profile kept. Any in format
 * 22 is none it ever wrote: refused; anything else, the validator judges.
 */
function fromFormat22(value: Record<string, unknown>): Record<string, unknown> {
  return "memberships" in value
    ? { ...value, version: 23, memberships: undefined }
    : { ...value, version: 23, memberships: [] };
}

/**
 * Settings of format 23 as format 24: the same, without Stripe linked. Any link in format 23 is
 * none it ever wrote: refused; anything else, the validator judges.
 */
function fromFormat23(value: Record<string, unknown>): Record<string, unknown> {
  return "bankCard" in value
    ? { ...value, version: 24, bankCard: undefined }
    : { ...value, version: 24, bankCard: null };
}

/**
 * Settings of format 24 as format 25: the same, no bank card on the payment links. The choice in
 * format 24 is none it ever wrote: refused; anything else, the validator judges.
 */
function fromFormat24(value: Record<string, unknown>): Record<string, unknown> {
  return "bankCardLinks" in value
    ? { ...value, version: 25, bankCardLinks: undefined }
    : { ...value, version: 25, bankCardLinks: false };
}

/**
 * Settings of format 25 as format 26: the same, no former share known. A merchant who converts a
 * share is asked once how it is sold; what the changes of the share had left unsold stays in
 * bitcoin, as the app left it then (a release up to the last change). Any of the three fields in
 * format 25 is none it ever wrote: refused; anything else, the validator judges.
 */
function fromFormat25(value: Record<string, unknown>): Record<string, unknown> {
  if ("formerSplits" in value || "saleMode" in value || "splitReleases" in value) {
    return { ...value, version: 26, formerSplits: undefined };
  }
  const { splitSince, bitcoinPercent } = value;
  const merchant = settingsHaveMainWallet(value as Pick<MerchantSettings, "signUp" | "usage">);
  return {
    ...value,
    version: 26,
    formerSplits: [],
    saleMode: merchant && isPercent(bitcoinPercent) && bitcoinPercent < 100 ? "unset" : "auto",
    splitReleases:
      merchant && isUnixSeconds(splitSince) && splitSince > 0
        ? [{ since: 0, through: splitSince, at: splitSince }]
        : []
  };
}

/**
 * Settings of format 26 as format 27: the same, without a contact for the customers. Either of its
 * fields in format 26 is none it ever wrote: refused; anything else, the validator judges.
 */
function fromFormat26(value: Record<string, unknown>): Record<string, unknown> {
  return "supportEmail" in value || "supportWebsite" in value
    ? { ...value, version: 27, supportEmail: undefined }
    : { ...value, version: 27, supportEmail: "", supportWebsite: "" };
}

/**
 * Settings saved by a newer version of the app, in a format this one cannot read (staging gets
 * OTA updates, which can be rolled back): never replace them, they would be lost.
 */
export class NewerSettingsFormatError extends Error {
  constructor() {
    super("Merchant settings of a newer format");
    this.name = "NewerSettingsFormatError";
  }
}

/**
 * Settings read back (device, backup). Throws NewerSettingsFormatError for a format newer than this
 * app's; formats 26 to 12 are converted (fromFormat26 to fromFormat12); null when the value is not
 * valid settings, those of a format before 12 included
 * (none is converted: no data of before is kept).
 */
export function parseMerchantSettings(value: unknown): MerchantSettings | null {
  const version = (value as { version?: unknown } | null)?.version;
  if (typeof version === "number" && version > CURRENT_VERSION) {
    throw new NewerSettingsFormatError();
  }
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  // Each format after `version`, in order, up to this app's.
  const steps: [number, (value: Record<string, unknown>) => Record<string, unknown>][] = [
    [12, fromFormat12],
    [13, fromFormat13],
    [14, fromFormat14],
    [15, fromFormat15],
    [16, fromFormat16],
    [17, fromFormat17],
    [18, fromFormat18],
    [19, fromFormat19],
    [20, fromFormat20],
    [21, fromFormat21],
    [22, fromFormat22],
    [23, fromFormat23],
    [24, fromFormat24],
    [25, fromFormat25],
    [26, fromFormat26]
  ];
  const current =
    typeof version === "number" && version >= 12 && version < CURRENT_VERSION
      ? steps.reduce(
          (converted, [from, step]) => (version <= from ? step(converted) : converted),
          record
        )
      : value;
  if (!isMerchantSettings(current)) return null;
  if (current !== value) convertedSettings.add(current);
  return current;
}

/** The settings read in an older format (parseMerchantSettings). */
const convertedSettings = new WeakSet<MerchantSettings>();

/** Whether `settings`, as parseMerchantSettings gave them, were read in an older format. */
export function wereConverted(settings: MerchantSettings): boolean {
  return convertedSettings.has(settings);
}

/** Unix time in seconds, the unit of `updatedAt` (and of Nostr's `created_at`). */
export function unixSeconds(now: number = Date.now()): number {
  return Math.floor(now / 1000);
}

/**
 * The settings changed by `patch`, with an `updatedAt` after the previous one even when the
 * clock is behind it or two changes fall in the same second: the newest copy must always win.
 * A change of the share kept in bitcoin applies from the time of the change (`now`, `splitSince`),
 * unless the patch says since when itself; a merchant's former share is kept (`formerSplits`).
 */
export function touchSettings(
  previous: MerchantSettings,
  patch: SettingsPatch,
  now: number = Date.now()
): MerchantSettings {
  const shareChanged =
    patch.bitcoinPercent !== undefined && patch.bitcoinPercent !== previous.bitcoinPercent;
  const { splitSince, bitcoinPercent } = previous;
  return {
    ...previous,
    ...patch,
    ...(shareChanged && patch.splitSince === undefined
      ? { splitSince: Math.max(unixSeconds(now), splitSince + 1) }
      : {}),
    ...(shareChanged && settingsHaveMainWallet(previous)
      ? {
          formerSplits: [...previous.formerSplits, { since: splitSince, bitcoinPercent }].slice(
            -FORMER_SPLITS_MAX
          )
        }
      : {}),
    updatedAt: Math.max(unixSeconds(now), previous.updatedAt + 1)
  };
}

/**
 * The share of a payment received at `timestamp` (Unix seconds) kept in bitcoin: that of its time.
 * Before the oldest share known, that one.
 */
export function splitAt(
  splits: Pick<AccountSplits, "bitcoinPercent" | "splitSince" | "formerSplits">,
  timestamp: number
): number {
  if (timestamp > splits.splitSince) return splits.bitcoinPercent;
  const former = splits.formerSplits.findLast(({ since }) => since < timestamp);
  return (former ?? splits.formerSplits[0] ?? splits).bitcoinPercent;
}

/** The newest of `copies` by `updatedAt`, the first one on a tie; null when there is none. */
export function newestSettings(...copies: (MerchantSettings | null)[]): MerchantSettings | null {
  return copies.reduce<MerchantSettings | null>(
    (best, copy) => (copy && (!best || copy.updatedAt > best.updatedAt) ? copy : best),
    null
  );
}

/**
 * The state of an account just created: nothing chosen yet, 100 % bitcoin, the payout currency
 * and country detected at creation (src/features/account/detection.ts), on the device's relays,
 * with the user handle of the passkey that created it (null when not known).
 */
export function initialSettings(
  {
    businessName,
    payoutCurrency,
    detectedCountry,
    relays,
    passkeyUserHandle
  }: Pick<
    MerchantSettings,
    "businessName" | "payoutCurrency" | "detectedCountry" | "passkeyUserHandle"
  > & {
    relays: readonly string[];
  },
  now: number = Date.now()
): MerchantSettings {
  return {
    version: 27,
    updatedAt: unixSeconds(now),
    signUp: "usage",
    businessName,
    usage: null,
    bitcoinPercent: 100,
    payoutCurrency,
    displayCurrency: payoutCurrency,
    detectedCountry,
    payoutAccountId: null,
    onchainPayments: true,
    relays: [...relays],
    logo: null,
    fullLogo: null,
    fullLogoOnDark: null,
    businessAddress: null,
    companyNumber: "",
    vatNumber: "",
    devices: [],
    vatRate: null,
    onchainTolerance: 0,
    formerAddressMetadata: [],
    bitcoinNode: null,
    productLookup: true,
    splitSince: unixSeconds(now),
    formerSplits: [],
    saleMode: "auto",
    splitReleases: [],
    legacyTransfers: [],
    recoveryCheck: { ...NO_RECOVERY_CHECK },
    passkeyUserHandle,
    domain: null,
    withCards: false,
    memberships: [],
    bankCard: null,
    bankCardLinks: false,
    supportEmail: "",
    supportWebsite: ""
  };
}

/**
 * The wallet id (see getWalletId) as it keys the stored settings, a file name on native and a
 * `localStorage` key on the web: hex digits only, so that it can never leave the settings
 * directory, and lowercase.
 */
export function settingsWalletId(walletId: string): string {
  if (!/^[0-9a-f]{2,130}$/i.test(walletId)) throw new Error("Invalid wallet id");
  return walletId.toLowerCase();
}

/**
 * Business name generated at sign-up, e.g. "Merchant 7F3A": `word` in
 * the app language, then the last 4 hex digits of the wallet id. They are stable for the account
 * and tell two accounts apart; the first digits would not (the id is a compressed public key,
 * which starts with 02 or 03).
 */
export function businessName(word: string, walletId: string): string {
  return `${word} ${walletId.slice(-4).toUpperCase()}`;
}
