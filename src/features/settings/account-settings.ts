import { MAX_VAT_BASIS_POINTS } from "@/config/invoices";
import { copyExportEpoch } from "@/lib/team/export-epoch";
import { ownerDevicesSecret } from "@/lib/team/keys";
import { TOLERANCE_STEP } from "@/config/onchain";
import {
  getAccountSettings,
  getAccountTeamKeys,
  getAccountWalletId,
  isAccountOpenedByWords,
  updateAccount,
  whenAccountSynced,
  whenBackedUp,
  type BackupOutcome
} from "@/features/account/session";
import { copyCardMonths, copyCardRecords } from "@/features/card/relays-move";
import { copyCatalog } from "@/features/catalog/catalog";
import { copyInvoices, copyLateInvoices } from "@/features/invoices/invoices";
import { settlingHolders } from "@/features/payment-link/owner-finals";
import { takingsSuspendedFrom } from "@/features/recovery-check/policy";
import { noteRelaysMove } from "@/features/settings/declarations-copy";
import { copySettingsImages } from "@/features/settings/moved-records";
import { findIntegrationPending } from "@/features/team/integration-pending";
import { moveTeam, relayCall, syncTeamChannels } from "@/features/team/owner";
import { readRoster } from "@/features/team/roster";
import { findUnsettled } from "@/features/team/unsettled";
import { refreshTerminalDetails } from "@/features/terminal/activate";
import { settingsHaveMainWallet } from "@/features/account/main-wallet";
import { renameAccountPasskey } from "@/features/account/passkey-name";
import { confirmAccountPasskey } from "@/features/account/wallet-access";
import { syncAddressDescription } from "@/features/terminal/address-description";
import { saveDeviceBankCardLink } from "@/features/tap-to-pay/device-link";
import { saveBranding } from "@/features/terminal/branding";
import { savePosOptions } from "@/features/terminal/options";
import { copyPaymentRates } from "@/features/wallet/payment-rates";
import { copyMtpSales } from "@/features/sell/sale-records";
import { copyContactPayments } from "@/features/contacts/contact-payments";
import { copyContacts } from "@/features/contacts/contacts";
import { copyWalletSends } from "@/features/wallet/wallet-sends";
import { copyLegacyHistory } from "@/features/migration/history-import";
import { holdActivity } from "@/lib/activity";
import {
  normalizeSupportEmail,
  normalizeSupportWebsite,
  supportContactFields
} from "@/lib/contact/support-contact";
import { isDomain } from "@/lib/domain-proof/domain";
import { inBatches } from "@/lib/batches";
import { logFailure } from "@/lib/log/log";
import { PNG_MIME, createImage, publishImageToMajority, type ImageRef } from "@/lib/media/image";
import { parseBitcoinNode, type BitcoinNode } from "@/lib/onchain/node";
import { MAX_ONCHAIN_TOLERANCE } from "@/lib/onchain/tolerance";
import { nowUnix } from "@/lib/rates/snapshot";
import { parseRelayList, sameRelayList } from "@/lib/relays/list";
import {
  isBankCardSetting,
  linkOf,
  type BankCardLink,
  type BankCardSetting
} from "@/lib/tap-to-pay/link";
import {
  chosenRelays,
  liveRelays,
  replaceRetiredRelays,
  updatedRelays
} from "@/lib/relays/retired";
import {
  BUSINESS_ADDRESS_FIELD_MAX_LENGTH,
  BUSINESS_NUMBER_MAX_LENGTH,
  type BusinessAddress,
  fullLogoViews,
  type MerchantSettings,
  type SettingsPatch,
  type SplitRelease,
  SPLIT_RELEASES_MAX
} from "@/lib/settings/merchant";

/*
 * The owner's changes in "Settings", saved live: each one is
 * saved in the account's settings (on the device, then backed up on the relays, session.ts). It is
 * saved once a relay took its backup (the screen shows its loader
 * until then, then says so); then this device's point of sale follows it (its profile, options and
 * branding), and so do the employees' devices, through their channels (src/features/team/owner.ts),
 * in the background. When no relay took it, the change is cancelled: what it wrote is put back.
 */

/** Longest business name: it shares the header and the side bar's card with other details. */
export const BUSINESS_NAME_MAX_LENGTH = 60;

export type SettingsErrorCode =
  /** No finished account is open. */
  | "noAccount"
  | "invalid"
  /**
   * The relays did not answer: they could not tell whether the business's sales are final (a
   * change of relays).
   */
  | "unreachable"
  /**
   * Fewer than a majority of the relays took an image (the avatar, the full logo): its reference
   * would lead nowhere, nothing changes. Said as "unreachable", or as the relays' fault while they
   * answer this device (useSettingsErrorMessage).
   */
  | "imageUnpublished"
  /** A change of relays while a sale of the business is not final yet (unsettled.ts). */
  | "salesInProgress"
  /**
   * A change of relays while an integration has a payment not final yet: an order whose address
   * is leased, or a payment being confirmed (integration-pending.ts).
   */
  | "integrationsPending"
  /** No relay took the change's backup: the change is cancelled. */
  | "unpublished"
  /** A backup of a newer format is on the relays (never published over): the change is cancelled. */
  | "newerBackup";

export class SettingsError extends Error {
  readonly code: SettingsErrorCode;

  constructor(code: SettingsErrorCode, message: string) {
    super(message);
    this.name = "SettingsError";
    this.code = code;
  }
}

/** The open account's settings, once its sign-up is done: SettingsError "noAccount" otherwise. */
function openSettings(): MerchantSettings {
  const settings = getAccountSettings();
  if (!settings || settings.signUp !== "done") {
    throw new SettingsError("noAccount", "No finished account is open");
  }
  return settings;
}

/**
 * Brings this device's point of sale in step with the account's settings: its profile (business
 * name and currency), its options (on-chain payments, their tolerance, the Bitcoin node, the
 * deadline of the check of the 12 words, the bank card and the contact on its payment links) and
 * its branding (the avatar, and the views of the full logo and of its light version). Never rejects.
 */
export async function applyToThisDevice(settings: MerchantSettings): Promise<void> {
  const walletId = getAccountWalletId();
  if (!walletId) return;
  try {
    await refreshTerminalDetails(settings);
    await savePosOptions(walletId, {
      onchain: settings.onchainPayments,
      onchainTolerance: settings.onchainTolerance,
      bitcoinNode: settings.bitcoinNode,
      suspendedFrom: takingsSuspendedFrom(settings.recoveryCheck),
      ...(settings.bankCardLinks ? { cardLinks: true } : {}),
      ...supportContactFields(settings)
    });
    await saveBranding(walletId, {
      logo: settings.logo,
      avatar: null,
      ...fullLogoViews(settings)
    });
    // The Stripe link: the point of sale takes bank cards in till mode too.
    await saveDeviceBankCardLink(walletId, settings.bankCard ? linkOf(settings.bankCard) : null);
  } catch (error) {
    logFailure("Applying the settings to this device failed", error);
  }
}

/**
 * After a change of the open account's settings, saved or cancelled (here, or the check of its 12
 * words: src/features/recovery-check/): this device follows the settings as they are now, not
 * the copy the change saved (another change, saved after it, may have been cancelled since), then
 * the members' channels in the background (syncTeamChannels). Nothing follows an account opened
 * with its words: the device, borrowed maybe, keeps nothing of it. Never rejects.
 */
export async function followAccountSettings(): Promise<void> {
  if (isAccountOpenedByWords()) return;
  const settings = getAccountSettings();
  if (settings) await applyToThisDevice(settings);
  void syncTeamChannels();
}

/**
 * Saves a change of the open account, from the settings as the relays left them, once a relay took
 * its backup; when none did, puts back what it wrote (undo) and rejects (unpublishedError).
 */
async function save(
  patch: (settings: MerchantSettings) => SettingsPatch
): Promise<MerchantSettings> {
  openSettings();
  await whenAccountSynced();
  const walletId = getAccountWalletId();
  // The values the change replaced, read in the same write.
  let replaced: SettingsPatch = {};
  const saved = await updateAccount((current) => {
    const change = patch(current);
    replaced = Object.fromEntries(
      (Object.keys(change) as (keyof SettingsPatch)[]).map((key) => [key, current[key]])
    );
    return change;
  });
  const outcome = await whenBackedUp(saved);
  if (outcome !== "published") {
    // Closed: its keys are wiped, the change is published at the account's next opening.
    if (outcome !== "closed") await undo(walletId, saved, replaced);
    throw unpublishedError(outcome);
  }
  await followAccountSettings();
  return saved;
}

/**
 * Puts back `replaced`, the values a change that saved `saved` replaced, when no majority of the
 * relays took its backup (the change is cancelled). Only the fields still as it
 * wrote them: another change made since stays. Then this device and the employees' channels follow
 * the settings put back (applied: another change, taken by a relay meanwhile, may have carried
 * this one).
 * The settings put back are backed up in the background, as any change: at the latest at the
 * account's next opening (session.ts), dated after a copy of the change a relay took too late.
 */
async function undo(
  walletId: string | null,
  saved: MerchantSettings,
  replaced: SettingsPatch
): Promise<void> {
  const keys = Object.keys(replaced) as (keyof SettingsPatch)[];
  const asSaved = (settings: MerchantSettings) =>
    keys.filter((key) => Object.is(settings[key], saved[key]));
  const current = getAccountSettings();
  // Another account opened meanwhile: never written there.
  if (!current || getAccountWalletId() !== walletId) {
    throw new SettingsError("noAccount", "The account closed before its change was cancelled");
  }
  if (asSaved(current).length > 0) {
    await updateAccount(
      (latest) =>
        Object.fromEntries(asSaved(latest).map((key) => [key, replaced[key]])) as SettingsPatch
    );
  }
  await followAccountSettings();
}

/** Why a change whose backup no majority of the relays took is not saved (save, changeRelays). */
function unpublishedError(outcome: Exclude<BackupOutcome, "published">): SettingsError {
  switch (outcome) {
    case "frozen":
      return new SettingsError("newerBackup", "A backup of a newer format is on the relays");
    case "closed":
      return new SettingsError("noAccount", "The account closed before its backup went out");
    case "unreachable":
      return new SettingsError("unpublished", "No majority of the relays took the backup");
  }
}

/** The business name as saved: trimmed, at most BUSINESS_NAME_MAX_LENGTH characters. */
export function normalizeBusinessName(name: string): string {
  return name.trim().slice(0, BUSINESS_NAME_MAX_LENGTH);
}

/**
 * "Business name". Once saved, the description of the account's Lightning address follows it in
 * the background (address-description.ts): the name payers and card holders see. Its failure never
 * undoes the rename; it is tried again at the next unlock. The account's passkey is renamed after
 * it in the device's password managers too, where the platform allows it (passkey-name.ts): once,
 * a failure only logged.
 */
export function changeBusinessName(name: string): Promise<MerchantSettings> {
  const businessName = normalizeBusinessName(name);
  if (businessName === "") return Promise.reject(new SettingsError("invalid", "No name"));
  return save(() => ({ businessName })).then((settings) => {
    void syncAddressDescription();
    void renameAccountPasskey(settings);
    return settings;
  });
}

/** A line of the business's address as saved: trimmed, at most its longest length. */
export function normalizeAddressLine(line: string): string {
  // Trimmed again once cut: a line ending in a space where it is cut is no valid line.
  return line.trim().slice(0, BUSINESS_ADDRESS_FIELD_MAX_LENGTH).trim();
}

/**
 * "Business address", one line at a time: the street, the
 * postal code, the city (`typed` trimmed; "" empties it) or the country (an ISO 3166-1 alpha-2
 * code). Merged into the address as the relays left it, so that a line changed on another device
 * stays; the first line typed starts it, in the account's detected country.
 */
export function changeBusinessAddress(
  line: keyof BusinessAddress,
  typed: string
): Promise<MerchantSettings> {
  const value = line === "country" ? typed : normalizeAddressLine(typed);
  if (line === "country" && !/^[A-Z]{2}$/.test(value)) {
    return Promise.reject(new SettingsError("invalid", "Not a country code"));
  }
  return save((current) => {
    const address: BusinessAddress = current.businessAddress ?? {
      street: "",
      postalCode: "",
      city: "",
      country: current.detectedCountry
    };
    return { businessAddress: { ...address, [line]: value } };
  });
}

/**
 * The business's company number or VAT number, named by its
 * country (src/features/invoices/business-details.ts): `typed` trimmed, at most
 * BUSINESS_NUMBER_MAX_LENGTH characters; "" removes it.
 */
export function changeBusinessNumber(
  which: "companyNumber" | "vatNumber",
  typed: string
): Promise<MerchantSettings> {
  const value = typed.trim().slice(0, BUSINESS_NUMBER_MAX_LENGTH).trim();
  return save(() => ({ [which]: value }));
}

/**
 * "Contact for your customers" (src/lib/contact/support-contact.ts): the email address or the
 * website `typed`, each saved on its own; "" removes it.
 */
export function changeSupportContact(
  which: "supportEmail" | "supportWebsite",
  typed: string
): Promise<MerchantSettings> {
  const value =
    which === "supportEmail" ? normalizeSupportEmail(typed) : normalizeSupportWebsite(typed);
  if (value === null) return Promise.reject(new SettingsError("invalid", "Not a contact"));
  return save(() => ({ [which]: value }));
}

/**
 * "Verified domain" (src/lib/domain-proof/): the business's domain, as parseDomain gives it, null
 * to remove it. The same domain again keeps when its proof was found; another one starts unproven.
 * Its claim on the relays follows (src/features/domain-proof/owner.ts).
 */
export function changeDomain(name: string | null): Promise<MerchantSettings> {
  if (name !== null && !isDomain(name)) {
    return Promise.reject(new SettingsError("invalid", "Not a domain"));
  }
  return save((current) => ({
    domain:
      name === null
        ? null
        : current.domain?.name === name
          ? current.domain
          : { name, provenAt: null }
  }));
}

/**
 * Records that one of the owner's devices found the proof of `name` (its DNS record), once: a
 * proof found then lost is told apart from one still to create. Nothing when the domain is another
 * one by now, or its proof was found before.
 */
export async function noteDomainProven(name: string, at: number = nowUnix()): Promise<void> {
  const current = getAccountSettings();
  if (current?.domain?.name !== name || current.domain.provenAt !== null) return;
  await save((latest) =>
    latest.domain?.name === name && latest.domain.provenAt === null
      ? { domain: { name, provenAt: at } }
      : {}
  );
}

/** "Reference currency": what the point of sale counts in, on every device of the business. */
export function changeDisplayCurrency(currency: string): Promise<MerchantSettings> {
  if (!/^[A-Z]{3}$/.test(currency)) {
    return Promise.reject(new SettingsError("invalid", "Not a currency code"));
  }
  return save(() => ({ displayCurrency: currency }));
}

/**
 * "On-chain payments": whether the point of sale's invoices (the owner's devices' and the
 * employees') also offer an on-chain address; never the invoices of "New invoice", the
 * assistants' nor the integrations' orders.
 */
export function changeOnchainPayments(onchainPayments: boolean): Promise<MerchantSettings> {
  return save(() => ({ onchainPayments }));
}

/**
 * "Underpayment tolerance" (src/lib/onchain/tolerance.ts): in basis
 * points, by tenths of a percent (TOLERANCE_STEP) from 0 (none) to MAX_ONCHAIN_TOLERANCE. It
 * applies to the sales created afterwards, on every device of the business and for its
 * integrations (their channels carry it).
 */
export function changeOnchainTolerance(onchainTolerance: number): Promise<MerchantSettings> {
  if (
    !Number.isSafeInteger(onchainTolerance) ||
    onchainTolerance < 0 ||
    onchainTolerance > MAX_ONCHAIN_TOLERANCE ||
    onchainTolerance % TOLERANCE_STEP !== 0
  ) {
    return Promise.reject(new SettingsError("invalid", "Not a tolerance"));
  }
  return save(() => ({ onchainTolerance }));
}

/**
 * "Bitcoin node" (src/lib/onchain/node.ts): the merchant's own
 * node, where the owner's devices, the employees' and the integrations' servers (their channels
 * carry it) and the account's wallet read the chain; null for mempool.space. Only a node in its
 * one spelling is saved.
 */
export function changeBitcoinNode(bitcoinNode: BitcoinNode | null): Promise<MerchantSettings> {
  if (bitcoinNode !== null && parseBitcoinNode(bitcoinNode) === null) {
    return Promise.reject(new SettingsError("invalid", "Not a Bitcoin node"));
  }
  return save(() => ({
    bitcoinNode:
      bitcoinNode === null
        ? null
        : { url: bitcoinNode.url, fallback: bitcoinNode.fallback, payers: bitcoinNode.payers }
  }));
}

/**
 * "Look up scanned products": whether a product scanned
 * into the catalogue is looked up on Open Food Facts, on every device of the account.
 */
export function changeProductLookup(productLookup: boolean): Promise<MerchantSettings> {
  return save(() => ({ productLookup }));
}

/**
 * "Bank card" (src/features/tap-to-pay/): links the business's Stripe account, its key and the
 * location chosen, checked by the screen before (stripe-api.ts). `team`: whether the employees'
 * devices take bank cards too; a new link turns it on, a replaced key keeps it.
 */
export function linkBankCard(link: BankCardLink, team?: boolean): Promise<MerchantSettings> {
  return save((settings) => {
    const setting: BankCardSetting = {
      ...link,
      team: team ?? settings.bankCard?.team ?? true
    };
    if (!isBankCardSetting(setting)) throw new SettingsError("invalid", "Not a Stripe link");
    return { bankCard: setting };
  });
}

/** "Also on my employees' phones": whether the employees' channels carry the Stripe link. */
export function changeBankCardTeam(team: boolean): Promise<MerchantSettings> {
  return save((settings) => {
    if (!settings.bankCard) throw new SettingsError("invalid", "Stripe is not linked");
    return { bankCard: { ...settings.bankCard, team } };
  });
}

/** "Bank card on payment links": whether the links made from then on take a bank card too. */
export function changeBankCardLinks(bankCardLinks: boolean): Promise<MerchantSettings> {
  return save((settings) => {
    if (!settings.bankCard) throw new SettingsError("invalid", "Stripe is not linked");
    return { bankCardLinks };
  });
}

/** "Disconnect Stripe": the link leaves the settings, hence the owner's devices and the team's. */
export function disconnectBankCard(): Promise<MerchantSettings> {
  return save(() => ({ bankCard: null, bankCardLinks: false }));
}

/**
 * "Default VAT rate" (the only value of an invoice kept in the account): what a new line of an
 * invoice starts with, in basis points; null for the standard
 * rate of the account's country (config/invoices.ts).
 */
export function changeVatRate(vatRate: number | null): Promise<MerchantSettings> {
  if (
    vatRate !== null &&
    (!Number.isSafeInteger(vatRate) || vatRate < 0 || vatRate > MAX_VAT_BASIS_POINTS)
  ) {
    return Promise.reject(new SettingsError("invalid", "Not a VAT rate"));
  }
  return save(() => ({ vatRate }));
}

/**
 * "Split" and "Bank account": the share kept in bitcoin, the payout currency and the
 * Mt Pelerin bank account the fiat share is wired to (its id: null at 100 % bitcoin, required
 * below; its details stay Mt Pelerin's). Another bank account while the share is sold automatically
 * (`saleMode`) asks for the passkey first: no sale asks for it. Its prompt dismissed, nothing is
 * saved and it rejects with the passkey's `cancelled` (toUnlockFailure gives null for it).
 */
export async function changeSplit({
  bitcoinPercent,
  payoutCurrency,
  payoutAccountId,
  release = null
}: {
  bitcoinPercent: number;
  payoutCurrency: string;
  payoutAccountId: string | null;
  /** What waits for its sale, kept in bitcoin in the same change (releaseSplitShare). */
  release?: SplitRelease | null;
}): Promise<MerchantSettings> {
  if ((bitcoinPercent === 100) !== (payoutAccountId === null)) {
    throw new SettingsError("invalid", "A bank account exactly below 100 %");
  }
  const settings = openSettings();
  if (
    payoutAccountId !== null &&
    payoutAccountId !== settings.payoutAccountId &&
    settings.saleMode === "auto" &&
    settingsHaveMainWallet(settings)
  ) {
    await confirmAccountPasskey({ accountWallet: false });
  }
  return save((current) => ({
    bitcoinPercent,
    payoutCurrency,
    payoutAccountId,
    ...(release === null ? {} : { splitReleases: withRelease(current.splitReleases, release) })
  }));
}

/** `releases` with `release`, what of it one of them covers already left out. */
function withRelease(releases: SplitRelease[], { through, ...release }: SplitRelease) {
  const since = Math.max(release.since, releases.at(-1)?.through ?? 0);
  if (since >= through) return releases;
  return [...releases, { since, through, at: Math.max(release.at, through) }].slice(
    -SPLIT_RELEASES_MAX
  );
}

/**
 * "Keep in bitcoin": the share to convert of the receipts of `release` that no sale covers is no
 * longer to sell (src/features/sell/split-release.ts).
 */
export function releaseSplitShare(release: SplitRelease): Promise<MerchantSettings> {
  return save((current) => ({ splitReleases: withRelease(current.splitReleases, release) }));
}

/**
 * How the share to convert is sold. "auto" is asked for with the passkey first
 * (src/features/sell/auto-sale.ts): the sales no longer ask for it.
 */
export function changeSaleMode(saleMode: "auto" | "manual"): Promise<MerchantSettings> {
  return save(() => ({ saleMode }));
}

/**
 * "Create my merchant profile": a card holder's account
 * becomes a merchant's, with the split and the bank account of the merchant sign-up's steps (as
 * changeSplit), in one change, so that a relay takes both or neither (cancelled then: the account
 * stays a card holder's). For good: no way back to a card holder's account. Only then may its
 * wallet exist (main-wallet.ts): this device's point of sale is prepared by the caller
 * (activateTerminal), the account's other devices at their next unlock (device-kind.ts). An account
 * already a merchant's (a former attempt whose point of sale was not prepared) only changes its
 * split.
 */
export function becomeMerchant(answers: {
  bitcoinPercent: number;
  payoutCurrency: string;
  payoutAccountId: string | null;
}): Promise<MerchantSettings> {
  const { bitcoinPercent, payoutCurrency, payoutAccountId } = answers;
  if ((bitcoinPercent === 100) !== (payoutAccountId === null)) {
    return Promise.reject(new SettingsError("invalid", "A bank account exactly below 100 %"));
  }
  return save((current) =>
    current.usage === "card"
      ? { usage: "merchant", bitcoinPercent, payoutCurrency, payoutAccountId }
      : { bitcoinPercent, payoutCurrency, payoutAccountId }
  );
}

/**
 * The business's avatar (`logo` of the settings): the image (a JPEG of MAX_AVATAR_BYTES at most)
 * goes to a majority of the account's relays first (else SettingsError "imageUnpublished" and
 * nothing changes), then its reference is saved (save). Null removes it (the initials again).
 */
export async function changeLogo(bytes: Uint8Array | null): Promise<MerchantSettings> {
  openSettings();
  // The relays as the sync left them: another device may have changed the account's list, where
  // the reference is saved (save) and where the devices look for the image.
  await whenAccountSynced();
  const settings = openSettings();
  let logo: ImageRef | null = null;
  if (bytes) {
    const image = createImage(bytes, nowUnix());
    try {
      await publishImageToMajority(image.event, image.ref, settings.relays);
    } catch {
      throw new SettingsError("imageUnpublished", "No majority of the relays took the logo");
    }
    logo = image.ref;
  }
  return save(() => ({ logo }));
}

/** Which image of the full logo a change is of: the logo itself, or its light version. */
export type FullLogoVariant = "main" | "onDark";

/**
 * The business's full logo (`variant` "main") or its light version for a dark background
 * ("onDark"): the image (a PNG of MAX_IMAGE_BYTES at most, src/features/media/logo-image.ts) goes
 * to a majority of the account's relays first (else SettingsError "imageUnpublished" and nothing
 * changes), then its reference is saved (save). Null removes it; removing the logo removes its
 * light version too, in the same change. A light version without the logo is refused
 * (SettingsError "invalid"), as bytes that are no PNG.
 */
export async function changeFullLogo(
  bytes: Uint8Array | null,
  variant: FullLogoVariant
): Promise<MerchantSettings> {
  openSettings();
  // The relays as the sync left them, as changeLogo.
  await whenAccountSynced();
  const settings = openSettings();
  if (variant === "onDark" && bytes !== null && settings.fullLogo === null) {
    throw new SettingsError("invalid", "A light version needs the logo");
  }
  let image: ImageRef | null = null;
  if (bytes) {
    let created: ReturnType<typeof createImage>;
    try {
      created = createImage(bytes, nowUnix(), PNG_MIME);
    } catch {
      throw new SettingsError("invalid", "Not a PNG of one record");
    }
    try {
      await publishImageToMajority(created.event, created.ref, settings.relays);
    } catch {
      throw new SettingsError("imageUnpublished", "No majority of the relays took the logo");
    }
    image = created.ref;
  }
  return save((current) => {
    if (variant === "main") {
      return image ? { fullLogo: image } : { fullLogo: null, fullLogoOnDark: null };
    }
    // The logo removed meanwhile (another device): no light version alone.
    if (image && current.fullLogo === null) {
      throw new SettingsError("invalid", "A light version needs the logo");
    }
    return { fullLogoOnDark: image };
  });
}

/**
 * "Nostr relays": the account's new list (1 to MAX_RELAYS relays), without any transition.
 * Refused while a sale of the business is not final yet, its employees'
 * and the owner's devices' included, a payment link without its final version too (SettingsError
 * "salesInProgress"; "unreachable" when the relays could not tell, unsettled.ts), or while an
 * integration has a payment not final yet ("integrationsPending", integration-pending.ts): nothing
 * made on the list left is followed any more. The
 * backup goes once to the list left too, with the notice of the move, where the owner's other
 * devices find the new one (session.ts); the logo and the articles are copied to the new relays.
 * So are the cards' records (src/features/card/relays-move.ts): the copies of their months first,
 * the history past its records' 90 days, before anything changes ("unreachable" when no majority
 * of the relays gives or takes them), the rest once the change is saved. And the invoices of
 * "New invoice" with the counter of their numbers (src/lib/invoice/upkeep.ts), before
 * anything changes too ("unreachable" likewise: read on the new list, an invoice missing would no
 * longer show, a counter missing would give the numbers given already again); what another of the
 * owner's devices writes on the list left meanwhile follows once the change is saved.
 *
 * The employees and the integrations follow (moveTeam): their records go to
 * the new relays first, then their channels name the new relays, on the list left, where their
 * devices read, and on the new one; nobody is removed. When the lists cannot take them, TeamError
 * "unreachable" and nothing changes.
 *
 * Saved once a relay took the backup, as any change (save); when none did, the team moves back
 * to the list left and the change is cancelled. When the team cannot move back (the relays out of
 * reach), the new list stays: TeamError "unreachable", its backup published at the account's next
 * opening.
 *
 * A relay sattle.me retired (src/lib/relays/retired.ts) is never saved: its replacement is, as the
 * account's opening would make it (replaceAccountRetiredRelays). A list the merchant changed to
 * FORMER_DEFAULT_RELAYS exactly is saved as chosenRelays makes it, which the account's opening
 * never extends: the relays the merchant removed stay removed. One change of relays at a time.
 */
export async function changeRelays(next: readonly string[]): Promise<MerchantSettings> {
  const typed = parseRelayList([...next]);
  if (!typed) throw new SettingsError("invalid", "Not a valid list of relays");
  // A relay sattle.me retired is never saved again: its replacement is (retired.ts). The list
  // typed, unchanged, is no change: chosenRelays applies to a change only.
  const replaced = replaceRetiredRelays(typed) ?? typed;
  // The records it copies to the new list may take minutes (a long history of the cards, a relay
  // out of reach): the auto-lock never closes the account meanwhile, as "Delete account".
  const release = holdActivity();
  try {
    return await oneChangeOfRelays(async () => {
      const before = openSettings();
      if (sameRelayList(before.relays, replaced)) return before;
      const relays = chosenRelays(replaced);
      return moveRelays(() => relays);
    });
  } finally {
    release();
  }
}

/**
 * The account's list as it becomes by itself (updatedRelays, src/lib/relays/retired.ts): the relays
 * sattle.me retired replaced, and FORMER_DEFAULT_RELAYS exactly, before or after that, made
 * DEFAULT_RELAYS, in one change made as changeRelays makes one, from the list the relays left (the
 * account synced): null when it stays as it is, nothing changed. Started by itself at the
 * account's opening, without its owner seeing anything (src/features/relays/retired-relays.ts),
 * which holds the activity, or not, from `onMoving`: called once the checks passed, before
 * anything is copied (never while the move waits). Payment links not final yet do not hold it back
 * (findUnsettled's `links`): each lives on the relays its URL names. A sale's invoice not final
 * yet, or an integration's payment, does, as for changeRelays. Rejects as changeRelays when it
 * cannot be made now (a sale not final yet, no majority of the relays not retired or of the new
 * list answering, the account closed): the caller tries again later.
 */
export function replaceAccountRetiredRelays(
  onMoving?: () => void
): Promise<MerchantSettings | null> {
  return oneChangeOfRelays(async () => {
    openSettings();
    await whenAccountSynced();
    if (!updatedRelays(openSettings().relays)) return null;
    return moveRelays((relays) => updatedRelays(relays), { links: false, onMoving });
  });
}

/** The change of the account's relays under way, the owner's or a replacement's: one at a time. */
let relaysChanges: Promise<unknown> = Promise.resolve();

/** Runs `change` once the changes of relays before it are over. */
function oneChangeOfRelays<T>(change: () => Promise<T>): Promise<T> {
  const run = relaysChanges.then(change);
  relaysChanges = run.catch(() => undefined);
  return run;
}

/** What a change of relays waits for, and what it is told (moveRelays). */
type MoveOptions = {
  /**
   * Whether payment links not final yet hold the change back (findUnsettled's `links`): always for
   * a change of the owner's, never for the replacement of the relays sattle.me retired.
   */
  links?: boolean;
  /** Called once the checks passed, before anything is copied. */
  onMoving?: () => void;
};

/**
 * `copy` (a copy of the change: null or false when no majority of the relays gave or took it)
 * resolved, or SettingsError "unreachable" `message` (the step that failed).
 */
async function copied<T>(copy: Promise<T>, message: string): Promise<Exclude<T, null | false>> {
  const result = await copy;
  if (result === null || result === false) throw new SettingsError("unreachable", message);
  return result as Exclude<T, null | false>;
}

/**
 * Changes the account's relays to `nextOf` the list the relays left (the account synced); nothing
 * when it gives null or the same list. What is read and written on the list left is on its relays
 * sattle.me did not retire (liveRelays): a retired relay is taken as dead, so that the list it
 * leaves needs a majority of the others only. Another relay out of reach counts as ever: an
 * outage of the merchant's network or of a relay kept never moves the account.
 *
 * In order: the checks, then the copies made before anything changes, then the team's move
 * (moveTeam), then the backup. Within the checks, and within the copies, what does not depend on
 * the rest runs at once: a slow relay, which each step waits for, makes the change as long as its
 * longest step, not as their sum. Each step rejects with its own message; one that fails rejects
 * the change at once, the others ending in the background without any effect but their copies on
 * the new list (made again at the next try). They fit the relays' limits: a few subscriptions per
 * relay at once (MAX_SUBSCRIPTIONS, src/lib/nostr/relay.ts: one more waits for a slot), and each
 * copy publishes COPIES_AT_ONCE events at a time.
 */
async function moveRelays(
  nextOf: (relays: readonly string[]) => readonly string[] | null,
  { links = true, onMoving }: MoveOptions = {}
): Promise<MerchantSettings> {
  const before = openSettings();
  // The settings as the relays left them: their relays and the owner's devices.
  await whenAccountSynced();
  const team = getAccountTeamKeys();
  const settings = openSettings();
  if (!team) throw new SettingsError("noAccount", "No finished account is open");
  const next = nextOf(settings.relays);
  const relays = next && parseRelayList([...next]);
  if (!relays) {
    if (next) throw new SettingsError("invalid", "Not a valid list of relays");
    return settings;
  }
  if (sameRelayList(settings.relays, relays)) return settings;
  // Where the list left is read and written.
  const left = liveRelays(settings.relays);
  const [roster] = await Promise.all([
    // Every employee: the roster a majority of the relays gave (one on the others could be
    // missing).
    readRoster(team, left).then((read) => {
      if (read.status !== "read") {
        throw new SettingsError("unreachable", "No majority of the relays gave the roster");
      }
      return read;
    }),
    // The new list answers, a majority of it: nothing written there could be read otherwise (every
    // write of the change, its backup included, waits for a majority of the list it goes to).
    // Before anything changes: a change half made would have to be undone on a list out of reach.
    readRoster(team, relays).then((read) => {
      if (read.status !== "read") {
        throw new SettingsError("unreachable", "No majority of the new relays answered");
      }
    })
  ]);
  await Promise.all([
    (async () => {
      // Those removed within the year too: their removal no longer waits for their sales
      // (removeEmployee), which must not be left open on the list left any more than an
      // employee's still there (their records made after their removal never count,
      // findUnsettled).
      const unsettled = await findUnsettled(
        team,
        settlingHolders(team, roster.roster, settings.devices),
        { thisDevice: true, relays: left, links }
      );
      if (unsettled === null) {
        throw new SettingsError(
          "unreachable",
          "The relays could not tell whether the sales are final"
        );
      }
      if (unsettled.invoices + unsettled.links > 0) {
        throw new SettingsError("salesInProgress", "A sale of the business is not final yet");
      }
    })(),
    (async () => {
      // An integration's open lease names no witness yet: it is not copied to the new list
      // (declarations-copy.ts), where a server would find its address free and lease it to
      // another order: refused, as the removal of an integration.
      const pending = await inBatches(roster.roster.integrations, 1, (integration) =>
        findIntegrationPending(team, integration, { ...relayCall(team), relays: left })
      );
      if (pending === null) {
        throw new SettingsError(
          "unreachable",
          "The relays could not tell the integrations' payments"
        );
      }
      if (pending.some(({ open, confirming }) => open + confirming > 0)) {
        throw new SettingsError(
          "integrationsPending",
          "An integration has a payment not final yet"
        );
      }
    })()
  ]);
  onMoving?.();
  // On the new list before anything changes, as "Wallet"'s copies (moveTeam): copied again at the
  // next try when the change does not go through.
  const [cardMonths, invoices] = await Promise.all([
    // The copies of the cards' months: nothing else keeps their history past 90 days.
    copied(
      copyCardMonths(left, relays),
      "No majority of the relays gave or took the cards' months"
    ),
    // The invoices and the counter of their numbers: nothing else keeps them.
    copied(copyInvoices(team, left, relays), "No majority of the relays gave or took the invoices"),
    // The account's export epoch: on a list without it, a device would seal its records as before
    // the epoch, and an epoch raised there would serve its keys again.
    copied(
      copyExportEpoch(ownerDevicesSecret(team), left, relays),
      "No majority of the relays gave or took the export epoch"
    ),
    // The history copied from the v2 account: nothing keeps it once the v2 service ends. Its
    // message without a digit, as the journal keeps an error's message (src/lib/log/entry.ts).
    copied(
      copyLegacyHistory(team, left, relays),
      "No majority of the relays gave or took the history of the former app"
    )
  ]);
  const walletId = getAccountWalletId();
  const moved = await moveTeam(relays, liveRelays);
  const outcome = await whenBackedUp(moved);
  if (outcome !== "published") {
    if (outcome === "closed" || getAccountWalletId() !== walletId) {
      // The account closed before the change went out or was cancelled: it stays saved on the
      // device, published at the account's next opening (session.ts). Its declarations are copied
      // then, unless the list left is the account's again (copyPendingDeclarations).
      void noteRelaysMove(walletId, left, moved.updatedAt);
    }
    if (outcome !== "closed") {
      if (getAccountWalletId() !== walletId) {
        throw new SettingsError("noAccount", "The account closed before its change was cancelled");
      }
      // The channels name the list left again, on both lists (moveTeam).
      try {
        await moveTeam(settings.relays);
      } catch (error) {
        // The new list stays: the devices and the logo follow it, as after a change taken.
        await followAccountSettings();
        const now = getAccountSettings();
        if (now && !sameRelayList(now.relays, before.relays)) {
          void copySettingsImages(now, now.relays, left);
          void copyCatalog(team, left, now.relays);
          void copyLateInvoices(team, left, now.relays, invoices);
          void copyPaymentRates(team, left, now.relays);
          void copyWalletSends(team, left, now.relays);
          void copyMtpSales(team, left, now.relays);
          void copyContacts(team, left, now.relays);
          void copyContactPayments(team, left, now.relays);
          void copyLegacyHistory(team, left, now.relays);
          void copyCardRecords(left, now.relays, cardMonths);
          void noteRelaysMove(walletId, left, now.updatedAt);
        }
        throw error;
      }
      await followAccountSettings();
    }
    throw unpublishedError(outcome);
  }
  await followAccountSettings();
  // The avatar, the full logo and its light version.
  void copySettingsImages(moved, moved.relays, left);
  // The articles follow, as the images of the settings ("Items").
  void copyCatalog(team, left, moved.relays);
  // What the list left got of the invoices since they were copied (another of the owner's devices).
  void copyLateInvoices(team, left, moved.relays, invoices);
  // The price of bitcoin at each payment, which "Export" reads (src/features/wallet/).
  void copyPaymentRates(team, left, moved.relays);
  // Each payment the wallet sent, which the assistants' export reads (wallet-sends.ts).
  void copyWalletSends(team, left, moved.relays);
  // Each sale to Mt Pelerin, which "Wallet" reads (src/features/sell/sale-records.ts).
  void copyMtpSales(team, left, moved.relays);
  // The wallet's contacts, and the contact each sending paid (src/features/contacts/).
  void copyContacts(team, left, moved.relays);
  void copyContactPayments(team, left, moved.relays);
  // The history copied from the v2 account (src/features/migration/history-import.ts).
  void copyLegacyHistory(team, left, moved.relays);
  // The cards' other records, and their images.
  void copyCardRecords(left, moved.relays, cardMonths);
  // And the registry's declarations of the wallet's payments: "Wallet" reads them on the
  // account's list (declarations-copy.ts). From the list moveTeam left, as the relays gave it; kept
  // on the device until copied, and copied again once the transition is over.
  void noteRelaysMove(walletId, left, moved.updatedAt);
  return moved;
}
