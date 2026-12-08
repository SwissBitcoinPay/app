import {
  encodeImageView,
  parseImageView,
  sameImageRef,
  sameImageView,
  type ImageRef,
  type ImageView
} from "@/lib/media/image";
import { BRANDING_RECORD_VERSION, type TerminalProfile } from "@/lib/terminal/model";
import { loadBrandingRecord, saveBrandingRecord } from "@/lib/terminal/profile";

import {
  accountRecord,
  loadAccountRecord,
  saveAccountRecord,
  useAccountRecord
} from "./account-record";

/*
 * What this device shows of the business and of its user: the business's
 * avatar, its full logo and the logo's light version, and an employee's own photo. The owner's
 * device saves the business's images from the account's settings once the account is open and at
 * each change (src/features/team/useTeamSync.ts, "Settings"), an employee's from its channel, its
 * photo when it picks one (src/features/team/member.ts). None, or another account's: the initials,
 * and no logo.
 */

export type Branding = {
  /** The business's avatar. */
  logo: ImageRef | null;
  /** The employee's photo; null on an owner's device. */
  avatar: ImageRef | null;
  /** The view of the business's full logo (src/lib/media/image.ts), null without one. */
  fullLogo: ImageView | null;
  /** The view of its light version, null without one (always without the logo). */
  fullLogoOnDark: ImageView | null;
};

const branding = accountRecord<Branding>({
  read: async () => {
    const saved = await loadBrandingRecord();
    if (!saved) return null;
    const fullLogo = parseImageView(saved.fullLogo);
    return {
      account: saved.account,
      value: {
        logo: saved.logo,
        avatar: saved.avatar,
        fullLogo,
        fullLogoOnDark: fullLogo ? parseImageView(saved.fullLogoOnDark) : null
      }
    };
  },
  write: (account, { logo, avatar, fullLogo, fullLogoOnDark }) =>
    saveBrandingRecord({
      version: BRANDING_RECORD_VERSION,
      account,
      logo,
      avatar,
      ...(fullLogo ? { fullLogo: encodeImageView(fullLogo) } : {}),
      ...(fullLogo && fullLogoOnDark ? { fullLogoOnDark: encodeImageView(fullLogoOnDark) } : {})
    }),
  same: (a, b) =>
    sameImageRef(a.logo, b.logo) &&
    sameImageRef(a.avatar, b.avatar) &&
    sameImageView(a.fullLogo, b.fullLogo) &&
    sameImageView(a.fullLogoOnDark, b.fullLogoOnDark)
});

/** Saves the branding of `account` (profileAccount), unless it is the one saved. */
export function saveBranding(account: string, value: Branding): Promise<void> {
  return saveAccountRecord(branding, account, value);
}

/** The branding saved for `account`, null when none (or another account's). */
export async function loadBrandingOf(account: string): Promise<Branding | null> {
  const saved = await branding.read();
  return saved && saved.account === account ? saved.value : null;
}

/** The branding of `profile`'s account, null when none. */
export function loadBranding(profile: TerminalProfile): Promise<Branding | null> {
  return loadAccountRecord(branding, profile);
}

/** The branding of `profile`'s account: undefined while it is read, null without one. */
export function useBranding(profile: TerminalProfile): Branding | null | undefined {
  return useAccountRecord(branding, profile);
}
