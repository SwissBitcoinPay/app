import type { IconName } from "@/components/ui/Icon";

import type { OwnerRubric } from "./OwnerRubrics";

/*
 * The rubrics of "Settings" as their tabs, rows and search results name them: the owner's (a
 * merchant's or a card holder's: OwnerSettings.tsx) and an employee's (MemberSettings.tsx).
 */

/** An employee's rubrics, in the order of its tabs. */
export type MemberRubric = "profile" | "display" | "printing" | "network" | "help" | "account";

export const MEMBER_RUBRICS: readonly MemberRubric[] = [
  "profile",
  "display",
  "printing",
  "network",
  "help",
  "account"
];

/** A rubric's tab and card: its icon. */
export const RUBRIC_ICONS: Record<OwnerRubric, IconName> = {
  identity: "store",
  address: "map",
  billing: "file-invoice",
  promotion: "bullhorn",
  display: "eye",
  charging: "coins",
  printing: "print",
  payouts: "landmark",
  network: "circle-nodes",
  security: "shield-halved",
  help: "circle-info",
  account: "user-lock"
};

/** A rubric's tab and card: its name. */
export const RUBRIC_LABELS = {
  identity: "settings.groups.identity",
  address: "settings.groups.address",
  billing: "settings.groups.billing",
  promotion: "settings.groups.promotion",
  display: "settings.groups.display",
  charging: "settings.groups.charging",
  printing: "settings.groups.printing",
  payouts: "settings.groups.payouts",
  network: "settings.groups.network",
  security: "settings.recovery.group",
  help: "settings.support.group",
  account: "settings.groups.account"
} as const satisfies Record<OwnerRubric, string>;

/** A theme of the owner's rubrics on a phone's "Settings" (OwnerSettings' `ownerSections`). */
export type RubricSection = "business" | "payments" | "app";

/** A theme's title, over its rubrics' card. */
export const SECTION_LABELS = {
  business: "settings.sections.business",
  payments: "settings.sections.payments",
  app: "settings.sections.app"
} as const satisfies Record<RubricSection, string>;

/** An employee's rubric's tab and card: its icon. */
export const MEMBER_ICONS: Record<MemberRubric, IconName> = {
  profile: "users",
  display: RUBRIC_ICONS.display,
  printing: RUBRIC_ICONS.printing,
  network: RUBRIC_ICONS.network,
  help: RUBRIC_ICONS.help,
  account: RUBRIC_ICONS.account
};

/** An employee's rubric's tab and card: its name. */
export const MEMBER_LABELS = {
  profile: "settings.yourProfile",
  display: RUBRIC_LABELS.display,
  printing: RUBRIC_LABELS.printing,
  network: RUBRIC_LABELS.network,
  help: RUBRIC_LABELS.help,
  account: RUBRIC_LABELS.account
} as const satisfies Record<MemberRubric, string>;
