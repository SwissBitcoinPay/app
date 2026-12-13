import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { useNotifications } from "@/features/notifications/NotificationsProvider";
import { logFailure } from "@/lib/log/log";
import type { ProfileNotice as Notice } from "@/lib/profiles/registry-format";
import { loadDeviceProfiles, updateDeviceProfiles } from "@/lib/profiles/registry";

/** The notice noted for the next run (removeSlot, relaunchApp), taken once: cleared at once. */
async function takeNotice(): Promise<Notice | null> {
  const notice = (await loadDeviceProfiles()).notice ?? null;
  if (!notice) return null;
  try {
    await updateDeviceProfiles((current) =>
      current.notice ? { ...current, notice: undefined } : null
    );
  } catch (error) {
    logFailure("Clearing a profile's notice failed", error);
  }
  return notice;
}

/** The notice this run took (the screens that tell it mount more than once). */
let taken: Promise<Notice | null> | null = null;
/** Whether a screen told it already: the welcome screen's, or the app's notification. */
let told = false;

/**
 * The notice this run opened with (registry-format.ts, `notice`), null when none or until read:
 * the welcome screen says it in its place (src/app/index.tsx), the app's screens as a
 * notification (ProfileNotice).
 */
export function useLaunchNotice(): Notice | null {
  const [notice, setNotice] = useState<Notice | null>(null);
  useEffect(() => {
    let alive = true;
    taken ??= takeNotice();
    void taken.then((read) => {
      if (alive && read && !told) setNotice(read);
    });
    return () => {
      alive = false;
    };
  }, []);
  return notice;
}

/** A screen told the launch's notice: no other tells it again in this run. */
export function noteLaunchNoticeTold(): void {
  told = true;
}

/**
 * What the app tells once after it reloaded on another profile: an employee's profile removed by
 * its business, or opened on another device. A warning over the app's screens, as long as the
 * other notifications.
 */
export function ProfileNotice() {
  const { t } = useTranslation();
  const { notify } = useNotifications();
  const notice = useLaunchNotice();
  useEffect(() => {
    if (!notice || told || (notice.kind !== "removed" && notice.kind !== "takenOver")) return;
    told = true;
    notify({
      tone: "warning",
      title: t(`profiles.notices.${notice.kind}Title`, { business: notice.business }),
      body: t(`profiles.notices.${notice.kind}Body`),
      key: "profile-notice"
    });
  }, [notice, notify, t]);
  return null;
}

/** Tests only: a new run, whose notice is taken again. */
export function resetProfileNotice(): void {
  taken = null;
  told = false;
}
