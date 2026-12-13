import { createContext, useContext } from "react";

/**
 * The profiles' list of the shell shown (AppShell, MemberAppShell), for what opens it from a screen
 * ("Profile shown" of a phone's "Settings", ShownProfileCard.tsx): `open` opens it above the dock
 * (a phone) or beside the side bar (a computer), `shown` tells it is open.
 */
export type ProfilesOpener = { open: () => void; shown: boolean };

export const ProfilesOpenerContext = createContext<ProfilesOpener | null>(null);

/** The shell's profiles' list; null outside a shell (nothing to open there). */
export function useProfilesOpener(): ProfilesOpener | null {
  return useContext(ProfilesOpenerContext);
}
