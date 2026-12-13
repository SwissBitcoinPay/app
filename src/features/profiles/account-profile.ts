import { useEffect, useState } from "react";

import { getTerminalProfile } from "@/features/terminal/profile-cache";
import { accountSlotOf } from "@/lib/profiles/registry-format";
import { loadDeviceProfiles } from "@/lib/profiles/registry";
import { activeSlot } from "@/lib/profiles/slots";
import { accountProfile, type AccountProfile } from "@/lib/terminal/model";
import { loadTerminalProfile } from "@/lib/terminal/profile";

/*
 * The device's one account (src/lib/profiles/registry.ts: its slot), whatever profile shows: its
 * cards pay from any profile, an employee's included (src/features/card/payments.ts). Read from its
 * slot's profile: the account's wallet id and backup key, no secret.
 */

/** The other slot's account profile, read once per run (it cannot change while another shows). */
let other: { slot: number; profile: Promise<AccountProfile | null> } | null = null;

/** The device's account profile, null when the device keeps no account. Never rejects. */
export async function loadAccountProfile(): Promise<AccountProfile | null> {
  const slot = accountSlotOf(await loadDeviceProfiles());
  // No account slot noted: the profile shown, when an account's (a slot not noted yet).
  if (slot === null || slot === activeSlot()) return accountProfile(await getTerminalProfile());
  if (other?.slot !== slot) {
    other = { slot, profile: loadTerminalProfile(slot).then(accountProfile) };
  }
  return other.profile;
}

/** loadAccountProfile, `undefined` while it is read. */
export function useAccountProfile(): AccountProfile | null | undefined {
  const [profile, setProfile] = useState<AccountProfile | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    void loadAccountProfile().then((read) => {
      if (alive) setProfile(read);
    });
    return () => {
      alive = false;
    };
  }, []);
  return profile;
}

/** Tests only: forgets what was read. */
export function resetAccountProfile(): void {
  other = null;
}
