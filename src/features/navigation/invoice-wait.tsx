import type { TFunction } from "i18next";
import type { StyleProp, ViewStyle } from "react-native";

import type { IconName } from "@/components/ui/Icon";
import { StateDot } from "@/components/ui/StateDot";
import type { InvoiceWait } from "@/features/terminal/pos";

import { DESTINATION_ICONS, type Destination } from "./destinations";

type T = TFunction;

/**
 * The dot of an invoice still waiting in "Charge", pulsing: the open
 * state's orange while it waits for its payment, the unconfirmed state's teal while its on-chain
 * payment waits for its confirmations.
 */
export function InvoiceWaitDot({
  wait,
  style,
  testID
}: {
  wait: Exclude<InvoiceWait, null>;
  style?: StyleProp<ViewStyle>;
  testID: string;
}) {
  return <StateDot state={wait} pulsing style={style} testID={testID} />;
}

/**
 * How a navigation names its destinations: an employee's (`true`, "member"), a card's profile's
 * ("card"), or the business's (`false`).
 */
export type Naming = boolean | "member" | "card";

/**
 * A destination's name: an employee's "Wallet" is "My activity", its own operations; a card's
 * profile's "Cards" is "Card", its page.
 */
export function destinationName(destination: Destination, t: T, member: Naming = false): string {
  if ((member === true || member === "member") && destination === "wallet") {
    return t("navigation.memberWallet");
  }
  if (member === "card" && destination === "cards") return t("navigation.card");
  return t(`navigation.destinations.${destination}`);
}

/** A destination's icon: "My activity" has the history's. */
export function destinationIcon(destination: Destination, member: Naming = false): IconName {
  return (member === true || member === "member") && destination === "wallet"
    ? "clock-rotate-left"
    : DESTINATION_ICONS[destination];
}

/** A destination's name for screen readers: the point of sale's says what its invoice waits for. */
export function destinationLabel(
  destination: Destination,
  wait: InvoiceWait,
  t: T,
  member: Naming = false
): string {
  const name = destinationName(destination, t, member);
  if (destination !== "pos" || wait === null) return name;
  return wait === "open"
    ? t("navigation.pendingLabel", { name })
    : t("navigation.confirmingLabel", { name });
}
