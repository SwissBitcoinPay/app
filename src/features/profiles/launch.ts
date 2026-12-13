import { useEffect, useState } from "react";

import { logFailure } from "@/lib/log/log";
import {
  readySlots,
  type DeviceProfiles,
  type PendingStep,
  type SlotKind
} from "@/lib/profiles/registry-format";
import { deviceProfiles, updateDeviceProfiles } from "@/lib/profiles/registry";
import { activeSlot } from "@/lib/profiles/slots";

/*
 * Where the launch (src/app/index.tsx) leads in the slot this run works in
 * (src/lib/profiles/slots.ts): its profile; the step a new slot was made for (add.ts); or, in a
 * slot without a profile, "Add a profile" when the device keeps others to go back to, else the
 * welcome screen.
 */

export type LaunchProfiles = {
  /** The step noted for this slot (taken: cleared as the launch reads it), null for none. */
  pending: PendingStep | null;
  /**
   * The slot's kind when it was made to add a profile (registry.ts: addSlot) while the device keeps
   * others: the welcome screen then offers the slot's own ways in only, with "Back". Null for a
   * device without another profile (the plain welcome screen).
   */
  adding: { kind: SlotKind } | null;
};

/** What the launch reads of the device's profiles (loaded by the root layout first). */
export function launchProfilesOf(profiles: DeviceProfiles | null, slot: number): LaunchProfiles {
  if (!profiles) return { pending: null, adding: null };
  const entry = profiles.slots.find((other) => other.slot === slot);
  const others = readySlots(profiles).filter((other) => other.slot !== slot);
  return {
    pending: profiles.pending ?? null,
    adding: entry && others.length > 0 ? { kind: entry.kind } : null
  };
}

/**
 * The launch's reading of the device's profiles, once per launch screen: its pending step taken
 * (cleared from the device's profiles, so that a stop during it never takes it again).
 */
export function useLaunchProfiles(): LaunchProfiles {
  const [read] = useState(() => launchProfilesOf(deviceProfiles(), activeSlot()));
  useEffect(() => {
    if (!read.pending) return;
    updateDeviceProfiles((current) =>
      current.pending ? { ...current, pending: undefined } : null
    ).catch((error: unknown) => {
      logFailure("Clearing a profile's pending step failed", error);
    });
  }, [read.pending]);
  return read;
}
