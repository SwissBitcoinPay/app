import type { ParseKeys, TFunction } from "i18next";

import {
  businessCountry,
  companyNumberLabel,
  vatNumberLabel
} from "@/features/invoices/business-details";
import type { MerchantSettings } from "@/lib/settings/merchant";
import {
  foldText,
  foldWithMap,
  foldedOccurrences,
  mergeRanges,
  type TextRange
} from "@/lib/text/fold";

import type { OwnerRubric } from "../OwnerRubrics";
import { MEMBER_LABELS, MEMBER_RUBRICS, RUBRIC_LABELS, type MemberRubric } from "../rubrics";

/*
 * The search of "Settings": every setting a holder can reach, named in the app's language, and
 * where each one is. Only the holder's own (a merchant's, a card holder's, an employee's), and only
 * those its screens show (the app's lock in the apps, "Install the app" where a browser installs
 * it): a result always leads to its setting. Names only, never a value of the account (an IBAN, the
 * business's name). The recovery phrase is never opened from here: its result lights "Security".
 */

type TranslationKey = ParseKeys<"translation">;

/**
 * Whose settings: a merchant's, a merchant's from one of its cards' profiles (the account's and the
 * app's only), a card holder's (no business), an employee's.
 */
export type SearchAudience = "merchant" | "card" | "cardHolder" | "member";

/** An owner's audience: a card holder's, else a merchant's from a card's profile or not. */
export function ownerAudience(cardHolder: boolean, card: boolean): SearchAudience {
  return cardHolder ? "cardHolder" : card ? "card" : "merchant";
}

/** A rubric of any holder: the owner's, or an employee's own "Your profile". */
export type SearchRubric = OwnerRubric | MemberRubric;

/**
 * A setting's block a result leads to: scrolled to and lit on its rubric's page (a phone) or tab
 * (a computer). The phone's "Settings" itself holds some ("Create my merchant profile", "Log out",
 * "Leave the business").
 */
export const SETTING_ANCHORS = [
  "business",
  "full-logo",
  "customer-contact",
  "domain",
  "address",
  "currency",
  "vat",
  "numbers",
  "promotion",
  "btc-map",
  "merchant-profile",
  "theme",
  "amount-unit",
  "install",
  "methods",
  "tolerance",
  "printer",
  "payouts",
  "relays",
  "node",
  "product-lookup",
  "passkey",
  "recovery",
  "app-lock",
  "support",
  "crash-reports",
  "profile",
  "delete-account",
  "logout",
  "leave"
] as const;

export type SettingAnchor = (typeof SETTING_ANCHORS)[number];

/** Whether `value` (a link's parameter) is an anchor of a setting: anything else is ignored. */
export function isSettingAnchor(value: unknown): value is SettingAnchor {
  return typeof value === "string" && (SETTING_ANCHORS as readonly string[]).includes(value);
}

/** A screen a rubric opens for a setting of its own: a phone's page, a computer's dialog or page. */
export type SettingsSubScreen = "domain" | "split" | "bank" | "relays" | "node";

/** Each sub-screen's name, after its rubric's in a result's path. */
const SUB_SCREEN_LABELS = {
  domain: "settings.domain.title",
  split: "settings.split",
  bank: "settings.bankAccount",
  relays: "settings.relays",
  node: "settings.node.title"
} as const satisfies Record<SettingsSubScreen, TranslationKey>;

/**
 * Where a result leads: a block of its rubric (`anchor`); a sub-screen, opened as it is (`screen`);
 * a block of the phone's "Settings" itself (`home`), on a computer the same block in its rubric's
 * tab, but "Log out", at the title's right.
 */
export type SettingsDestination =
  | { kind: "anchor"; anchor: SettingAnchor }
  | { kind: "screen"; screen: SettingsSubScreen }
  | { kind: "home"; anchor: SettingAnchor };

/** A setting as the search finds it. */
export type IndexedSetting = {
  /** Unique among a holder's settings. */
  id: string;
  rubric: SearchRubric;
  /** Its name, shown, its matches highlighted. */
  title: string;
  /** Its rubric's name, then its sub-screen's: "Payouts › Split". */
  path: string;
  /** Searched, never shown: its description, its fields' names. */
  hidden: readonly string[];
  to: SettingsDestination;
};

/** What the index depends on, besides the app's language. */
export type SettingsSearchContext = {
  audience: SearchAudience;
  /** The account's settings; null in till mode and on an employee's device. */
  settings: MerchantSettings | null;
  /** "Ask for biometrics to unlock the app" shows (useAppLockSwitch's `visible`). */
  appLockVisible: boolean;
  /** "Send crash reports" shows (useCrashReportsSwitch's `visible`). */
  crashReportsVisible: boolean;
  /** "Install the app" shows (useInstallOffer). */
  installOffered: boolean;
};

/** The rubrics of each holder, in the order of its cards and tabs (OwnerSettings, MemberSettings). */
export function searchRubrics(audience: SearchAudience): readonly SearchRubric[] {
  if (audience === "member") return MEMBER_RUBRICS;
  return audience === "cardHolder" || audience === "card"
    ? ["display", "network", "security", "help", "account"]
    : [
        "identity",
        "address",
        "billing",
        "promotion",
        "display",
        "charging",
        "printing",
        "payouts",
        "network",
        "security",
        "help",
        "account"
      ];
}

/** A rubric's name, as its tab and card say it. */
export function rubricLabelKey(rubric: SearchRubric): TranslationKey {
  return rubric === "profile" ? MEMBER_LABELS.profile : RUBRIC_LABELS[rubric];
}

/** A setting before it is named in the app's language. */
type Definition = {
  id: string;
  rubric: SearchRubric;
  title: TranslationKey;
  hidden?: readonly TranslationKey[];
  /** Searched, never shown, already in words (the company numbers' names of the country). */
  hiddenText?: readonly string[];
  to: SettingsDestination;
};

const anchor = (to: SettingAnchor): SettingsDestination => ({ kind: "anchor", anchor: to });
const screen = (to: SettingsSubScreen): SettingsDestination => ({ kind: "screen", screen: to });
const home = (to: SettingAnchor): SettingsDestination => ({ kind: "home", anchor: to });

/** The settings of a holder, in its rubrics' order, then each page's order. */
function definitions(t: TFunction, context: SettingsSearchContext): Definition[] {
  const { audience, settings } = context;
  // A card's profile: the merchant's settings, those of its rubrics only (settingsIndex).
  const merchant = audience === "merchant" || audience === "card";
  const cardHolder = audience === "cardHolder";
  const member = audience === "member";
  const owner = !member;
  const list: Definition[] = [];
  const add = (when: boolean, definition: Definition) => {
    if (when) list.push(definition);
  };

  // "Identity", "Address", "Billing": a merchant's business.
  add(merchant, {
    id: "business-name",
    rubric: "identity",
    title: "settings.businessName",
    hidden: ["settings.businessDescription"],
    to: anchor("business")
  });
  add(merchant, {
    id: "avatar",
    rubric: "identity",
    title: "settings.avatar",
    hidden: ["settings.avatarChange"],
    to: anchor("business")
  });
  add(merchant, {
    id: "full-logo",
    rubric: "identity",
    title: "settings.fullLogo.title",
    hidden: ["settings.fullLogo.description", "settings.fullLogo.light", "settings.fullLogo.dark"],
    to: anchor("full-logo")
  });
  add(merchant, {
    id: "customer-contact",
    rubric: "identity",
    title: "settings.contact.title",
    hidden: ["settings.contact.description", "settings.contact.email", "settings.contact.website"],
    to: anchor("customer-contact")
  });
  add(merchant, {
    id: "domain",
    rubric: "identity",
    title: "settings.domain.title",
    hidden: ["settings.domain.description"],
    to: anchor("domain")
  });
  add(merchant, {
    id: "domain-name",
    rubric: "identity",
    title: "settings.domain.field",
    hidden: ["settings.domain.record"],
    to: screen("domain")
  });
  add(merchant, {
    id: "address",
    rubric: "address",
    title: "settings.address.title",
    hidden: [
      "settings.address.description",
      "settings.address.street",
      "settings.address.postalCode",
      "settings.address.city",
      "settings.address.country"
    ],
    to: anchor("address")
  });
  add(merchant, {
    id: "currency",
    rubric: "billing",
    title: "settings.displayCurrency",
    hidden: ["settings.displayCurrencyDescription"],
    to: anchor("currency")
  });
  add(merchant, {
    id: "vat",
    rubric: "billing",
    title: "settings.vatRate",
    hidden: ["settings.vatRateDescription", "settings.vatRateField"],
    to: anchor("vat")
  });
  // The numbers' names of the business's country ("UID number"), known with the account open only.
  const country = settings ? businessCountry(settings) : null;
  add(merchant, {
    id: "numbers",
    rubric: "billing",
    title: "settings.numbers.title",
    hidden: ["settings.numbers.description"],
    hiddenText: settings ? [companyNumberLabel(t, country), vatNumberLabel(t, country)] : undefined,
    to: anchor("numbers")
  });

  // "Promotion": a merchant's, unlocked only (its form starts from the account's settings).
  add(merchant && settings !== null, {
    id: "promotion",
    rubric: "promotion",
    title: "settings.promotion.title",
    hidden: ["settings.promotion.sattle.title", "settings.promotion.sattle.caption"],
    to: anchor("promotion")
  });
  add(merchant && settings !== null, {
    id: "btc-map",
    rubric: "promotion",
    title: "settings.promotion.btcMap.title",
    hidden: ["settings.promotion.btcMap.caption"],
    to: anchor("btc-map")
  });

  // "Display": the device's own choices, and a card holder's display currency.
  add(cardHolder, {
    id: "merchant-profile",
    rubric: "display",
    title: "settings.merchant.section",
    hidden: ["settings.merchant.description", "settings.merchant.create"],
    to: home("merchant-profile")
  });
  add(cardHolder, {
    id: "currency",
    rubric: "display",
    title: "settings.displayCurrency",
    hidden: ["settings.displayCurrencyCardDescription"],
    to: anchor("currency")
  });
  const amountUnit: Definition = {
    id: "amount-unit",
    rubric: "display",
    title: "settings.amountUnit.title",
    hidden: ["settings.amountUnit.description"],
    to: anchor("amount-unit")
  };
  const theme: Definition = {
    id: "theme",
    rubric: "display",
    title: "settings.theme.title",
    hidden: [
      "settings.theme.description",
      "settings.theme.light",
      "settings.theme.dark",
      "settings.theme.system"
    ],
    to: anchor("theme")
  };
  // A card holder's page: its currency, what its lists write first, then its theme; a merchant's
  // (its currency in "Billing"): its theme first; an employee's: its theme alone.
  if (cardHolder) list.push(amountUnit, theme);
  else if (merchant) list.push(theme, amountUnit);
  else list.push(theme);
  add(context.installOffered, {
    id: "install",
    rubric: "display",
    title: "install.setting.title",
    to: anchor("install")
  });

  // "Payments" and "Payouts": a merchant's.
  add(merchant, {
    id: "methods",
    rubric: "charging",
    title: "settings.rubrics.methods",
    hidden: ["settings.rubrics.chargingDescription"],
    to: anchor("methods")
  });
  add(merchant, {
    id: "lightning",
    rubric: "charging",
    title: "settings.rubrics.lightning",
    to: anchor("methods")
  });
  add(merchant, {
    id: "onchain",
    rubric: "charging",
    title: "settings.onchain",
    hidden: ["settings.onchainDescription"],
    to: anchor("methods")
  });
  add(merchant, {
    id: "bank-card",
    rubric: "charging",
    title: "bankCard.settings.row",
    hidden: [
      "bankCard.settings.rowNotLinked",
      "bankCard.settings.linksSwitch",
      "bankCard.settings.teamSwitch"
    ],
    to: anchor("methods")
  });
  add(merchant, {
    id: "tolerance",
    rubric: "charging",
    title: "settings.tolerance",
    hidden: ["settings.toleranceDescription", "settings.toleranceField"],
    to: anchor("tolerance")
  });
  // "Printing": a merchant's, and an employee's on its own device.
  add(merchant || member, {
    id: "printer",
    rubric: "printing",
    title: "receipts.settings.printer",
    hidden: [
      "receipts.print",
      "receipts.settings.auto",
      "receipts.settings.test",
      "receipts.settings.paper",
      "receipts.settings.bluetooth",
      "receipts.settings.network",
      "receipts.settings.system"
    ],
    to: anchor("printer")
  });
  add(merchant, {
    id: "split",
    rubric: "payouts",
    title: "settings.split",
    hidden: ["split.sattleFee"],
    to: anchor("payouts")
  });
  add(merchant, {
    id: "bank-account",
    rubric: "payouts",
    title: "settings.bankAccount",
    to: anchor("payouts")
  });
  add(merchant, {
    id: "split-share",
    rubric: "payouts",
    title: "split.sliderLabel",
    hidden: ["split.bitcoin"],
    to: screen("split")
  });
  add(merchant, {
    id: "payout-currency",
    rubric: "payouts",
    title: "currencyPicker.title",
    to: screen("split")
  });
  add(merchant, { id: "iban", rubric: "payouts", title: "bank.iban", to: screen("bank") });

  // "Your profile": an employee's, first.
  add(member, {
    id: "profile",
    rubric: "profile",
    title: "settings.yourProfile",
    hidden: ["settings.addPhoto", "settings.changePhoto", "settings.nameLocked"],
    to: anchor("profile")
  });

  // "Network": the relays (an employee's read only), a merchant's node and catalogue.
  add(true, {
    id: "relays",
    rubric: "network",
    title: "settings.relays",
    hidden: ["settings.relaysDescription"],
    to: anchor("relays")
  });
  add(owner, {
    id: "relays-add",
    rubric: "network",
    title: "relays.add",
    hidden: ["relays.address"],
    to: screen("relays")
  });
  add(merchant, {
    id: "node",
    rubric: "network",
    title: "settings.node.title",
    hidden: ["settings.node.description", "settings.node.mempoolTitle"],
    to: anchor("node")
  });
  add(merchant, {
    id: "node-own",
    rubric: "network",
    title: "settings.node.ownTitle",
    hidden: ["settings.node.ownDescription", "settings.node.urlLabel"],
    to: screen("node")
  });
  add(merchant, {
    id: "node-fallback",
    rubric: "network",
    title: "settings.node.fallbackTitle",
    hidden: ["settings.node.fallbackMempool", "settings.node.fallbackNone"],
    to: screen("node")
  });
  add(merchant, {
    id: "node-payers",
    rubric: "network",
    title: "settings.node.payersTitle",
    hidden: ["settings.node.payersLabel"],
    to: screen("node")
  });
  add(merchant, {
    id: "product-lookup",
    rubric: "network",
    title: "settings.productLookup.title",
    hidden: ["settings.productLookup.section", "settings.productLookup.caption"],
    to: anchor("product-lookup")
  });

  // "Security": never the phrase's own screen, nor its check.
  add(owner, {
    id: "passkey",
    rubric: "security",
    title: "settings.passkey.title",
    hidden: ["settings.passkey.description", "settings.passkey.check"],
    to: anchor("passkey")
  });
  add(owner, {
    id: "recovery",
    rubric: "security",
    title: "settings.recovery.title",
    hidden: ["settings.recovery.description"],
    to: anchor("recovery")
  });
  add(owner, {
    id: "recovery-check",
    rubric: "security",
    title: "recoveryCheck.banner.action",
    to: anchor("recovery")
  });
  add(merchant && context.appLockVisible, {
    id: "app-lock",
    rubric: "security",
    title: "settings.unlock.section",
    hidden: ["settings.unlock.title", "settings.unlock.description"],
    to: anchor("app-lock")
  });

  // "Help": everyone's.
  add(true, {
    id: "support",
    rubric: "help",
    title: "settings.support.contact",
    hidden: ["settings.support.section", "settings.support.description"],
    to: anchor("support")
  });
  add(true, {
    id: "support-attach",
    rubric: "help",
    title: "settings.support.attach",
    hidden: ["settings.support.attachCaption"],
    to: anchor("support")
  });
  add(context.crashReportsVisible, {
    id: "crash-reports",
    rubric: "help",
    title: "settings.support.reports",
    hidden: ["settings.support.reportsKinds", "settings.support.reportsCaption"],
    to: anchor("crash-reports")
  });

  // "Account".
  add(owner, {
    id: "delete-account",
    rubric: "account",
    title: "settings.delete.section",
    hidden: [cardHolder ? "settings.delete.card.description" : "settings.delete.description"],
    // A phone's page of "Account", as a computer's tab.
    to: anchor("delete-account")
  });
  add(owner, { id: "logout", rubric: "account", title: "settings.logout", to: home("logout") });
  add(member, {
    id: "leave",
    rubric: "account",
    title: "settings.leave",
    hidden: ["settings.leaveBody"],
    to: home("leave")
  });
  return list;
}

/**
 * A holder's settings, named in the app's language (`t`), in the order of its rubrics (its cards,
 * its tabs), then of each rubric's page.
 */
export function settingsIndex(t: TFunction, context: SettingsSearchContext): IndexedSetting[] {
  const rubrics = searchRubrics(context.audience);
  const position = (rubric: SearchRubric) => rubrics.indexOf(rubric);
  return (
    definitions(t, context)
      // Never a rubric the holder has not.
      .filter((definition) => position(definition.rubric) >= 0)
      // Stable: a rubric's settings keep their page's order.
      .sort((a, b) => position(a.rubric) - position(b.rubric))
      .map((definition) => {
        const rubric = t(rubricLabelKey(definition.rubric));
        return {
          id: definition.id,
          rubric: definition.rubric,
          title: t(definition.title),
          path:
            definition.to.kind === "screen"
              ? `${rubric} › ${t(SUB_SCREEN_LABELS[definition.to.screen])}`
              : rubric,
          hidden: [
            ...(definition.hidden ?? []).map((key) => t(key)),
            ...(definition.hiddenText ?? [])
          ],
          to: definition.to
        };
      })
  );
}

/** A setting found, the ranges of its title to highlight (none: found elsewhere than its title). */
export type SettingMatch = { setting: IndexedSetting; highlights: readonly TextRange[] };

/**
 * The settings of `index` that match `query`: each of its words (split on spaces), in any order,
 * found in the setting's title, its path or its hidden words, regardless of case and accents.
 * First those found all in their title, then in their title and path, then the others; each group
 * in the index's order. Nothing for an empty query.
 */
export function searchSettings(index: readonly IndexedSetting[], query: string): SettingMatch[] {
  const words = foldText(query)
    .split(/\s+/)
    .filter((word) => word !== "");
  if (words.length === 0) return [];
  const found: { match: SettingMatch; rank: number; order: number }[] = [];
  index.forEach((setting, order) => {
    const title = foldWithMap(setting.title);
    const path = foldText(setting.path);
    const hidden = setting.hidden.map(foldText);
    const inTitle = (word: string) => title.folded.includes(word);
    const inPath = (word: string) => path.includes(word);
    const inHidden = (word: string) => hidden.some((text) => text.includes(word));
    if (!words.every((word) => inTitle(word) || inPath(word) || inHidden(word))) return;
    const rank = words.every(inTitle)
      ? 0
      : words.every((word) => inTitle(word) || inPath(word))
        ? 1
        : 2;
    const highlights = mergeRanges(words.flatMap((word) => foldedOccurrences(title, word)));
    found.push({ match: { setting, highlights }, rank, order });
  });
  return found.sort((a, b) => a.rank - b.rank || a.order - b.order).map(({ match }) => match);
}
