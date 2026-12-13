import { lockTerminal } from "@/features/navigation/lock";
import type { InvoiceWait } from "@/features/terminal/pos";
import { logFailure } from "@/lib/log/log";
import type { ProfileLine } from "@/lib/profiles/registry-format";
import { setActiveLine } from "@/lib/profiles/registry";
import { activeSlot } from "@/lib/profiles/slots";

import { assertMayRelaunch, invoiceWaitNow, relaunchRefusal, type RelaunchRefusal } from "./guards";
import { relaunchApp } from "./relaunch";

/*
 * Switching profiles. Within the slot shown (the business and its account's cards, one card and
 * another), only the line changes: the account stays open, the screens navigate. To another slot
 * (an employee's profile, or back to the account), the app saves the line chosen, closes the
 * account (lockTerminal), then reloads (relaunch.ts): nothing of one slot's (its caches, timers,
 * connections) runs on in the other's.
 */

/** Why the app does not leave its slot now (guards.ts). */
export type SwitchRefusal = RelaunchRefusal;

/** What the app is doing when a switch is asked, which a switch to another slot would cut short. */
export type SwitchGuards = { invoiceWait: InvoiceWait };

/** Why `target` cannot be opened now, null when it can. Within the slot shown, never refused. */
export function switchRefusal(
  target: ProfileLine,
  { invoiceWait }: SwitchGuards = { invoiceWait: invoiceWaitNow() }
): SwitchRefusal | null {
  if (target.slot === activeSlot()) return null;
  return relaunchRefusal(invoiceWait);
}

/**
 * Opens `target`: "same" when it is in the slot shown (the caller navigates: the point of sale or
 * the card's page), "reload" once the app reloads in its slot. Rejects with RelaunchRefusedError
 * (the caller checks switchRefusal first, to say why), or when the device's profiles could not be
 * saved: nothing changed then.
 */
export async function switchToLine(target: ProfileLine): Promise<"same" | "reload"> {
  if (target.slot === activeSlot()) {
    await setActiveLine(target, false);
    return "same";
  }
  assertMayRelaunch();
  await setActiveLine(target);
  await lockTerminal().catch((error: unknown) => {
    // Destroyed anyway (connection.ts): the reload ends this run.
    logFailure("Disconnecting the wallet failed", error);
  });
  // A card's payment begun meanwhile ends first (relaunch.ts).
  await relaunchApp("profile switched");
  return "reload";
}
