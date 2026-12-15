import type { Href } from "expo-router";

import { tapToPayUnavailable } from "@/lib/tap-to-pay/terminal";

/*
 * Feature previews: a small window per notable new feature of a version, an animation drawn in the
 * app (scenes.ts), a title, a sentence, "Try it" and a cross. A version declares its previews in
 * release-notes/<version|next>/previews.json (releases.generated.ts), the most important first;
 * each is described here: who sees it, where it exists, and where "Try it" leads. Its texts are
 * `featurePreviews.items.<id>` in every language. A test keeps the two lists together
 * (feature-previews.test.ts): an id is in one version's file and here, or in neither.
 *
 * IRREVERSIBLE once released: an id. The accounts' records name the previews seen by it.
 */

/** Who a preview is for: the account's owner, an employee, a card holder. */
export type Audience = "owner" | "member" | "cardHolder";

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
  /** Where "Try it" leads: a destination open to each of its audiences. Absent: no "Try it". */
  action?: Href;
  /**
   * Whether this build and device have its feature, beyond its layouts and platforms (a build
   * without it, a device that cannot); absent: wherever its targets are.
   */
  available?: () => boolean;
};

export const PREVIEWS = {
  // "Promote my business for free" (Settings › Promotion, src/features/promotion/).
  promotion: { audiences: ["owner"], action: "/settings/promotion" },
  // The search at the top of "Settings" (src/features/settings/search/).
  "settings-search": { audiences: ["owner"], action: "/settings" },
  // Bank card payments (Settings › Payments › Bank card, src/features/tap-to-pay/): on the phones
  // that can take them (not the F-Droid build, an iPhone build without Apple's grant, an iPad).
  "bank-card": {
    audiences: ["owner"],
    layouts: ["mobile"],
    platforms: ["ios", "android"],
    action: "/settings/bank-card",
    available: () => tapToPayUnavailable() === null
  }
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
