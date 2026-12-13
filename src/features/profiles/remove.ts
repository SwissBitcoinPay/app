import { wipeSlot } from "@/features/settings/device-wipe";
import { getTerminalProfile } from "@/features/terminal/profile-cache";
import { logFailure } from "@/lib/log/log";
import type { ProfileLine, ProfileNotice } from "@/lib/profiles/registry-format";
import { readySlots } from "@/lib/profiles/registry-format";
import { deviceProfiles, loadDeviceProfiles, updateDeviceProfiles } from "@/lib/profiles/registry";
import { activeSlot } from "@/lib/profiles/slots";

import { relaunchApp } from "./relaunch";

/*
 * An employee's profile leaving the device ("Leave the business", a removal by the business, the
 * profile opened on another device): its slot is marked "wiping", its data removed (wipeSlot),
 * then the slot goes from the device's profiles. A removal the app could not finish (stopped
 * meanwhile, or a write refused) is finished at the next launch (finishSlotRemovals), before
 * anything reads the storage. Never the account's slot: the account leaves with the whole device
 * ("Log out", wipeDevice).
 */

/** Finishes the removal of `slot`: its data, then its entry. Rejects when its data stays. */
async function wipeAndForget(slot: number): Promise<void> {
  await wipeSlot(slot);
  await updateDeviceProfiles((current) =>
    current.slots.some((entry) => entry.slot === slot)
      ? { ...current, slots: current.slots.filter((entry) => entry.slot !== slot) }
      : null
  );
}

/**
 * Removes the employee's profile of `slot`: marked "wiping" first (a launch meanwhile finishes it),
 * its data removed, its entry gone. `notice`: told once after the reload in another profile
 * (registry-format.ts).
 * Resolves with the line the device opens next: another profile's (the one shown before, else the
 * first), or null when none is left (the welcome screen then opens in a slot never used, and says
 * `notice` itself).
 * Rejects when its data could not be removed: tried again at the next launch.
 */
export async function removeSlot(
  slot: number,
  { notice, empty = false }: { notice?: ProfileNotice; empty?: boolean } = {}
): Promise<ProfileLine | null> {
  await loadDeviceProfiles();
  let next: ProfileLine | null = null;
  await updateDeviceProfiles((current) => {
    const entry = current.slots.find((other) => other.slot === slot);
    // An account's slot left before its account was set up holds none of its data yet.
    if (entry?.kind === "account" && !empty) {
      throw new Error("The account's slot leaves with the device");
    }
    const slots = current.slots.map((other) =>
      other.slot === slot ? { ...other, state: "wiping" as const } : other
    );
    const others = readySlots({ ...current, slots }).filter((other) => other.slot !== slot);
    const previous = current.previous;
    if (current.active.slot !== slot) next = current.active;
    else if (previous && others.some((other) => other.slot === previous.slot)) next = previous;
    else if (others.length > 0) next = { slot: others[0]!.slot, cardId: null };
    return {
      ...current,
      slots,
      // No other profile left: the welcome screen, in a slot never used (numbers never used twice).
      active: next ?? { slot: current.nextSlot, cardId: null },
      nextSlot: next ? current.nextSlot : current.nextSlot + 1,
      previous: undefined,
      notice: notice ?? current.notice
    };
  });
  await wipeAndForget(slot);
  return next;
}

/**
 * Removes the employee's profile shown now (removeSlot), then the app reloads on the next line:
 * another profile's, or the welcome screen when none is left, which tells `notice`. A card's
 * payment under way ends first (relaunch.ts). Resolves once the reload is asked; rejects as
 * removeSlot.
 */
export async function removeActiveMemberSlot(notice?: ProfileNotice): Promise<void> {
  await removeSlot(activeSlot(), { notice });
  await relaunchApp("profile removed");
}

/**
 * "Back" from a profile being added (its slot holds no profile yet, registry.ts: addSlot): the
 * slot goes, and the app reloads on the line shown before. Rejects when the slot holds a profile,
 * or as removeSlot.
 */
export async function leaveEmptySlot(): Promise<void> {
  if (await getTerminalProfile()) throw new Error("The slot holds a profile");
  await removeSlot(activeSlot(), { empty: true });
  await relaunchApp("profile not added");
}

/**
 * At launch: finishes the removals a stop interrupted (slots still "wiping"). Never rejects: a
 * slot whose data stays is tried again at the next launch.
 */
export async function finishSlotRemovals(): Promise<void> {
  const profiles = deviceProfiles() ?? (await loadDeviceProfiles());
  for (const entry of profiles.slots) {
    if (entry.state !== "wiping") continue;
    try {
      await wipeAndForget(entry.slot);
    } catch (error) {
      logFailure("Removing a profile's data failed", error);
    }
  }
}
