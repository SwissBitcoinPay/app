import type { Href } from "expo-router";

import { getPaymentLinkOrigin } from "@/config/payment-links";
import { phoneTapSupported } from "@/lib/nfc/phone-tap";
import { tapToPayUnavailable } from "@/lib/tap-to-pay/terminal";

/*
 * Feature previews: a small window per notable new feature of a version, an animation drawn in the
 * app (scenes.ts), a title, a sentence, "Try it" and "Next". A version declares its previews in
 * release-notes/<version|next>/previews.json (releases.generated.ts), the most important first;
 * each is described here: who sees it, where it exists, and where "Try it" leads. Its title and
 * sentence are in the translations (`featurePreviews.items`), and a line of the version's notes is
 * marked with its id. A test keeps the lists together (feature-previews.test.ts): an id is in one
 * version's file and here, or in neither.
 *
 * IRREVERSIBLE once released: an id. The accounts' records name the previews seen by it.
 */

/** Who a preview is for: the account's owner, a card holder (an employee's device shows none). */
export type Audience = "owner" | "cardHolder";

/** The layout the app shows: a computer's (the side bar, from 1024 wide) or a phone's (the dock). */
export type Layout = "desktop" | "mobile";

/** Where the app runs: `Platform.OS` of the web app, the iPhone and iPad app, the Android app. */
export type PreviewPlatform = "web" | "ios" | "android";

export type Preview = {
  /** Who sees it (at least one). */
  audiences: readonly Audience[];
  /** The layouts its feature exists in; absent: both. */
  layouts?: readonly Layout[];
  /** The platforms its feature exists on; absent: all ("the apps": ios and android). */
  platforms?: readonly PreviewPlatform[];
  /**
   * Where "Try it" leads: a destination open to each of its audiences. Absent: no "Try it". A
   * setting: its phone's page, with `?focus=` its block (SETTING_ANCHORS), scrolled to and lit; a
   * computer shows the same in its tab of "Settings" (tabHref, src/features/settings/search/).
   */
  action?: Href;
  /**
   * Its destination opens in till mode too (the account closed): "Try it" asks no passkey. Absent:
   * it needs the account open, its passkey first.
   */
  tillMode?: boolean;
  /**
   * Whether this build and device have its feature, beyond its layouts and platforms (a build
   * without it, a device that cannot); absent: wherever its targets are.
   */
  available?: () => boolean;
};

export const PREVIEWS = {
  // "Promote my business for free" (Settings › Promotion, src/features/promotion/).
  promotion: { audiences: ["owner"], action: "/settings/promotion" },
  // The search at the top of "Settings" (src/features/settings/search/), till mode's too.
  "settings-search": { audiences: ["owner"], action: "/settings", tillMode: true },
  // Bank card payments (Settings › Payments › Bank card, src/features/tap-to-pay/): on the phones
  // that can take them (not an older binary, an iPhone build without Apple's grant, an iPad).
  "bank-card": {
    audiences: ["owner"],
    layouts: ["mobile"],
    platforms: ["ios", "android"],
    action: "/settings/bank-card",
    available: () => tapToPayUnavailable() === null
  },
  contacts: { audiences: ["owner"], action: "/wallet" },
  // A card's top-up from the bank through Mt Pelerin ("Cards" › "Top up", src/features/card/).
  "card-bank-topup": { audiences: ["cardHolder"], action: "/cards" },
  // An invoice offered to the payer's phone held to the till's (src/features/terminal/usePhoneTap.ts).
  "phone-tap": {
    audiences: ["owner"],
    layouts: ["mobile"],
    platforms: ["android"],
    action: "/pos",
    tillMode: true,
    available: () => phoneTapSupported()
  },
  // The code of one network alone, for a wallet that cannot read the unified one
  // (src/features/terminal/CodeKindSwitch.tsx).
  "code-choice": { audiences: ["owner"], action: "/pos", tillMode: true },
  // Bank cards on the payment links and the invoices (Settings › Payments › Bank card, "Bank
  // card on payment links"): where that setting is.
  "card-links": {
    audiences: ["owner"],
    layouts: ["mobile"],
    platforms: ["ios", "android"],
    action: "/settings/bank-card",
    available: () => tapToPayUnavailable() === null
  },
  // "Statistics" (src/features/sales/).
  "sales-dashboard": { audiences: ["owner"], action: "/stats" },
  // The magnifying glass beside "Export" in "Wallet" (src/features/activity/ActivitySearch.tsx).
  "wallet-search": { audiences: ["owner"], action: "/wallet" },
  // "Poster to print" of "Receive" in "Wallet" (src/features/wallet/poster/).
  poster: { audiences: ["owner"], action: "/wallet" },
  // "Contact for your customers" (Settings › Identity), shown on the payers' pages.
  "customer-contact": {
    audiences: ["owner"],
    action: "/settings/identity?focus=customer-contact"
  },
  // The payment pages at the top of "Integrations"
  // (src/features/integrations/PaymentPagesSection.tsx), whose links need this build's web app.
  "payment-page": {
    audiences: ["owner"],
    action: "/integrations",
    available: () => getPaymentLinkOrigin() !== null
  },
  // The sales' printed receipts (Settings › Printing, src/features/receipt/).
  receipts: { audiences: ["owner"], action: "/settings/printing" }
} as const satisfies Record<string, Preview>;

export type PreviewId = keyof typeof PREVIEWS;

/** Whether `id` is a preview this app knows (an id of a newer app's is not). */
export function isPreviewId(id: string): id is PreviewId {
  return Object.prototype.hasOwnProperty.call(PREVIEWS, id);
}

/** The preview of `id`, with its optional fields. */
export function previewOf(id: PreviewId): Preview {
  return PREVIEWS[id];
}
