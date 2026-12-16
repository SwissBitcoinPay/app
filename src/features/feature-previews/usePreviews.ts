import { router } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { AppState, Platform } from "react-native";

import { useIsDesktop } from "@/components/layout/useIsDesktop";
import { subscribeAccount } from "@/features/account/session";
import { getAppInfo } from "@/lib/app-info";

import { duePreviews } from "./due";
import { previewOf, type Audience, type PreviewId, type PreviewPlatform } from "./registry";
import {
  markPreviewSeen,
  syncFeaturePreviews,
  useKnownPreviews,
  type PreviewsSource
} from "./sync";

/** The previews come in once the navigation was calm this long, and leave as soon as it is not. */
export const ARRIVAL_DELAY_MS = 2000;

export type Previews = {
  /** The previews this device shows, in order; none while what the profile saw is unknown. */
  due: readonly PreviewId[];
  /** They came in: due, and the navigation calm for ARRIVAL_DELAY_MS (and still). */
  arrived: boolean;
  /** `id` closed: it leaves, seen on every device of the account. */
  close: (id: PreviewId) => void;
  /** "Try it": its screen opens, and it is seen. */
  act: (id: PreviewId) => void;
};

/** The platform the app runs on, among those previews target. */
function platformOf(): PreviewPlatform {
  return Platform.OS === "ios" || Platform.OS === "android" ? Platform.OS : "web";
}

/**
 * The feature previews of the profile shown (due.ts), for `audience`: `allowed` (an owner's or a
 * card holder's account unlocked; an employee's device always), and `calm` (nothing over the
 * navigation, no invoice, no screen of the whole window) for their arrival. What the profile saw is
 * read at once, again whenever the account opens and whenever the app comes back to the foreground
 * (sync.ts).
 */
export function usePreviews({
  audience,
  allowed,
  calm
}: {
  audience: Audience;
  allowed: boolean;
  calm: boolean;
}): Previews {
  const source: PreviewsSource = audience === "member" ? "device" : "account";
  const desktop = useIsDesktop();
  const known = useKnownPreviews(source);
  const info = useMemo(() => getAppInfo(), []);

  useEffect(() => {
    void syncFeaturePreviews(source);
    const states = AppState.addEventListener("change", (state) => {
      if (state === "active") void syncFeaturePreviews(source);
    });
    const accounts =
      source === "account" ? subscribeAccount(() => void syncFeaturePreviews(source)) : null;
    return () => {
      states.remove();
      accounts?.();
    };
  }, [source]);

  const due =
    allowed && known
      ? duePreviews({
          info,
          audience,
          layout: desktop ? "desktop" : "mobile",
          platform: platformOf(),
          state: known
        })
      : [];
  const waiting = due.length > 0 && calm;
  const [arrived, setArrived] = useState(false);
  // Out at once when it is no longer calm (adjusted while rendering); in after the delay.
  if (arrived && !waiting) setArrived(false);
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => setArrived(true), ARRIVAL_DELAY_MS);
    return () => clearTimeout(timer);
  }, [waiting]);

  return {
    due,
    arrived: arrived && waiting,
    close: (id) => void markPreviewSeen(id, source),
    act: (id) => {
      const action = previewOf(id).action;
      if (action !== undefined) router.push(action);
      void markPreviewSeen(id, source);
    }
  };
}
