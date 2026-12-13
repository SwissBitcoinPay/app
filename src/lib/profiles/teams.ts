import { loadMembership } from "@/lib/team/membership-store";

import { readySlots } from "./registry-format";
import { loadDeviceProfiles } from "./registry";
import { activeSlot } from "./slots";

/**
 * The slot other than the one shown whose employee's profile is of `team` (its key, hex), null
 * when none. Never rejects: an unreadable slot counts as none.
 */
export async function otherSlotOfTeam(team: string): Promise<number | null> {
  const profiles = await loadDeviceProfiles();
  for (const entry of readySlots(profiles)) {
    if (entry.slot === activeSlot() || entry.kind !== "member") continue;
    const membership = await loadMembership(entry.slot);
    if (membership?.team.toLowerCase() === team.toLowerCase()) return entry.slot;
  }
  return null;
}

/**
 * Whether the team of `team` (its key, hex) is an employee's profile of another slot of this
 * device: an invitation of it is refused (src/features/team/member.ts, `alreadySetUp`), one device
 * never joins a team twice. Never rejects: an unreadable slot counts as none.
 */
export async function teamInOtherSlot(team: string): Promise<boolean> {
  return (await otherSlotOfTeam(team)) !== null;
}
