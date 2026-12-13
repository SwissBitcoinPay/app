import type { Href } from "expo-router";

import type { IconName } from "@/components/ui/Icon";

/**
 * The app's destinations. "Invoices" is merged into "Wallet": the business's sales and payment
 * links are listed there. "Cards" is a card's page: each card of the account is a profile of its
 * own (src/features/profiles/), which shows it alone; the business's navigation has no "Cards"
 * (MERCHANT_DESTINATIONS), its route stays for the links that lead to a card. Only the point of
 * sale and "Settings" open in till mode, the latter as a reduced version (TILL_MODE_DESTINATIONS):
 * every other destination needs the passkey. A stored dock that still holds a former destination
 * (the referral page, "Invoices", "Cards") is the default again (parseDock).
 */
export const DESTINATIONS = [
  "pos",
  "wallet",
  "cards",
  "articles",
  "employees",
  "integrations",
  "settings"
] as const;

export type Destination = (typeof DESTINATIONS)[number];

/**
 * What opens in till mode, without the passkey: the point of sale, and "Settings" as a reduced
 * version, the account's settings greyed (LockedSettings.tsx).
 */
export const TILL_MODE_DESTINATIONS: readonly Destination[] = ["pos", "settings"];

/**
 * The navigation of an account's profile: its point of sale ("merchant"), one of its cards
 * ("card": its page only), or a card holder's account (an account opened to manage cards has
 * "Cards" and "Settings" only, no point of sale nor wallet of its own).
 */
export type ShellKind = "merchant" | "card" | "cardHolder";

/**
 * What the business's navigation shows: every destination but "Cards", whose page is a card's
 * profile (src/features/profiles/). Its route stays reachable (a code's link, "Add a card").
 */
export const MERCHANT_DESTINATIONS: readonly Destination[] = DESTINATIONS.filter(
  (destination) => destination !== "cards"
);

/** A card's profile of a merchant's account: its page. */
export const CARD_DESTINATIONS: readonly Destination[] = ["cards"];

/** A card holder's device: "Cards", then "Settings". */
export const CARD_HOLDER_DESTINATIONS: readonly Destination[] = ["cards", "settings"];

/** The destinations a device of `kind` may show. */
export function destinationsOf(kind: ShellKind): readonly Destination[] {
  switch (kind) {
    case "cardHolder":
      return CARD_HOLDER_DESTINATIONS;
    case "card":
      return CARD_DESTINATIONS;
    case "merchant":
      return DESTINATIONS;
  }
}

/** What the navigation of `kind` lists (destinationsOf without the routes it only keeps). */
export function navigationOf(kind: ShellKind): readonly Destination[] {
  return kind === "merchant" ? MERCHANT_DESTINATIONS : destinationsOf(kind);
}

/**
 * Where a device of `kind` opens, and goes back to when it locks: the point of sale, or "Cards"
 * on a card's profile or a card holder's (which asks the passkey there, LockedCards.tsx).
 */
export function homeOf(kind: ShellKind): Destination {
  return kind === "merchant" ? "pos" : "cards";
}

/**
 * Whether `destination` (a destination's or a tab's name) opens in till mode on a device of
 * `kind`: on a card's profile or a card holder's, their destinations do, "Cards" as a screen that
 * asks the passkey (nothing of the cards shows before it), "Settings" reduced, as an owner's.
 */
export function opensInTillMode(destination: string, kind: ShellKind = "merchant"): boolean {
  const open = kind === "merchant" ? TILL_MODE_DESTINATIONS : destinationsOf(kind);
  return (open as readonly string[]).includes(destination);
}

export const DESTINATION_ICONS: Record<Destination, IconName> = {
  pos: "calculator",
  wallet: "wallet",
  cards: "credit-card",
  articles: "tags",
  employees: "users",
  integrations: "plug",
  settings: "gear"
};

export const DESTINATION_HREFS: Record<Destination, Href> = {
  pos: "/pos",
  wallet: "/wallet",
  cards: "/cards",
  articles: "/articles",
  employees: "/employees",
  integrations: "/integrations",
  settings: "/settings"
};

/** The destination of a pathname: its first segment ("/pos/charge" is the point of sale). */
export function destinationOf(pathname: string): Destination | null {
  const first = pathname.split("/").find((segment) => segment !== "") ?? "";
  return DESTINATIONS.find((destination) => DESTINATION_HREFS[destination] === `/${first}`) ?? null;
}

/**
 * Screens over the whole window, without the side bar nor the dock: a
 * phone's rubrics of "Settings" (a computer shows them as tabs),
 * the split and the bank account (the sign-up's steps, from the settings, with their step header, as
 * "Create my merchant profile"'s), the list of relays on mobile, the recovery phrase, what
 * "Cards" opens (each with its own way back, as when it was in "Settings"), and the point of
 * sale's basket (with its own way back; the scan is a view of the point of sale).
 */
export function isFullScreenRoute(pathname: string): boolean {
  return [
    "/settings/identity",
    "/settings/domain",
    "/settings/address",
    "/settings/billing",
    "/settings/display",
    "/settings/charging",
    "/settings/payouts",
    "/settings/security",
    "/settings/account",
    "/settings/help",
    "/settings/profile",
    "/settings/network",
    "/settings/split",
    "/settings/bank",
    "/settings/merchant",
    "/settings/merchant-bank",
    "/settings/relays",
    "/settings/recovery",
    "/cards/pair",
    "/cards/history",
    "/cards/wake-journal",
    "/cards/extension-test",
    "/pos/basket"
  ].some((route) => pathname === route || pathname.startsWith(`${route}/`));
}

/**
 * Screens over the whole window on mobile only, without the dock ("New invoice" and an invoice's
 * details have their own header and pinned actions; the cards' map is drawn from edge to edge);
 * the desktop side bar stays beside them.
 */
export function isMobileFullScreenRoute(pathname: string): boolean {
  return ["/wallet/invoice", "/cards/map"].some(
    (route) => pathname === route || pathname.startsWith(`${route}/`)
  );
}

/**
 * Screens of the whole window on mobile that reach its bottom edge (the cards' map): the shell
 * keeps no band below them (ShellMain), what
 * they show keeps clear of the home indicator or the navigation bar itself. BTC Map's page does
 * (`viewport-fit=cover`, its bottom sheet and buttons above `env(safe-area-inset-bottom)`: read in
 * its page and styles), which iOS' WKWebView and Android's WebView (M144 and later,
 * Chromium's android_webview/docs/insets.md) give it as the system's insets over the view.
 */
export function isMobileEdgeToEdgeRoute(pathname: string): boolean {
  return pathname === "/cards/map";
}

/**
 * Desktop side bar: three groups, no customisation; "Wallet" in "Manage", then "Items". The
 * cards are profiles of their own (the side bar's block, src/features/profiles/).
 */
/** A group of the side bar: its title shown above its rows unless `titled` is false. */
export type SidebarGroup = {
  key: "sales" | "manage" | "account";
  items: Destination[];
  titled?: false;
};

export const SIDEBAR_GROUPS: SidebarGroup[] = [
  { key: "sales", items: ["pos"] },
  { key: "manage", items: ["wallet", "articles", "employees", "integrations"] },
  { key: "account", items: ["settings"] }
];

/**
 * An employee's device (a minimal navigation): the point of sale, "My activity", its own
 * operations, and "Settings". No padlock: the device holds no passkey of the account.
 */
export const MEMBER_DESTINATIONS: readonly Destination[] = ["pos", "wallet", "settings"];

/** A card holder's side bar (CARD_HOLDER_DESTINATIONS): no "Sales". */
export const CARD_HOLDER_SIDEBAR_GROUPS: SidebarGroup[] = [
  { key: "manage", items: ["cards"] },
  { key: "account", items: ["settings"] }
];

/** A card's profile's side bar (CARD_DESTINATIONS): its page alone, one row without a title. */
export const CARD_SIDEBAR_GROUPS: SidebarGroup[] = [
  { key: "manage", items: ["cards"], titled: false }
];

export const MEMBER_SIDEBAR_GROUPS: SidebarGroup[] = [
  { key: "sales", items: ["pos"] },
  { key: "manage", items: ["wallet"] },
  { key: "account", items: ["settings"] }
];

/**
 * Mobile dock, unlocked: the profile's chip, three free slots, then "More": four would leave
 * each slot under the touch floor (DOCK.minSlot) on a 390 px wide phone.
 */
export const DOCK_SLOTS = 3;

/**
 * The dock of a device that never customised it ("Invoices" being merged into "Wallet",
 * "Settings" takes its slot; "Employees" is in "More").
 */
export const DEFAULT_DOCK: readonly Destination[] = ["pos", "wallet", "settings"];

/**
 * A stored dock: three distinct destinations of the business's navigation. One stored with four
 * slots (before the profile's chip) keeps its first three, the fourth goes to "More". One that
 * holds a destination the navigation no longer has ("Cards") counts as none (the default), as
 * anything else.
 */
export function parseDock(value: unknown): Destination[] | null {
  if (!Array.isArray(value) || (value.length !== DOCK_SLOTS && value.length !== 4)) return null;
  const isDestination = (item: unknown): item is Destination =>
    (MERCHANT_DESTINATIONS as readonly unknown[]).includes(item);
  if (!value.every(isDestination) || new Set(value).size !== value.length) return null;
  return value.slice(0, DOCK_SLOTS);
}

/** The destinations out of the dock, in their order: the "More" panel's grid. */
export function restOf(dock: readonly Destination[]): Destination[] {
  return MERCHANT_DESTINATIONS.filter((destination) => !dock.includes(destination));
}

/**
 * The "More" grid after the dock changed from `before` to `after`, while the panel is open: the
 * destination that left the dock takes the place of the one that came in (nothing else moves).
 * Anything but such a swap gives the grid's usual order.
 */
export function keepPlaces(
  order: readonly Destination[],
  before: readonly Destination[],
  after: readonly Destination[]
): Destination[] {
  const rest = restOf(after);
  const left = before.filter((destination) => !after.includes(destination));
  const came = order.filter((destination) => after.includes(destination));
  const next =
    left.length === 1 && came.length === 1
      ? order.map((destination) => (destination === came[0] ? left[0]! : destination))
      : rest;
  return next.length === rest.length && rest.every((destination) => next.includes(destination))
    ? next
    : rest;
}

/** `slot` of the dock takes `destination`; one already in the dock swaps places with it. */
export function swapInDock(
  dock: readonly Destination[],
  slot: number,
  destination: Destination
): Destination[] {
  const next = [...dock];
  const from = next.indexOf(destination);
  if (from !== -1) next[from] = next[slot]!;
  next[slot] = destination;
  return next;
}
