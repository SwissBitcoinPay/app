import { router } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Platform } from "react-native";

import { useIsDesktop } from "@/components/layout/useIsDesktop";
import { subscribeAccount } from "@/features/account/session";
import { getAppInfo } from "@/lib/app-info";
import { onReturnToFront } from "@/lib/foreground";

import { MAX_PREVIEWS, duePreviews } from "./due";
import { previewOf, type Audience, type PreviewId, type PreviewPlatform } from "./registry";
import { markPreviewSeen, syncFeaturePreviews, useKnownPreviews } from "./sync";

/** The previews come in once the navigation was calm this long, and leave as soon as it is not. */
export const ARRIVAL_DELAY_MS = 600;

export type Previews = {
  /**
   * The previews this device shows, in order, MAX_PREVIEWS at most: the next one comes in as one is
   * seen. None while what the profile saw is unknown.
   */
  due: readonly PreviewId[];
  /** How many of them were seen on this device since none was due: "2 of 3" is `passed` 1. */
  passed: number;
  /** `passed` and every preview still to see, those not in `due` yet included: the "3" of it. */
  total: number;
  /** They came in: due, and the navigation calm for ARRIVAL_DELAY_MS (and still). */
  arrived: boolean;
  /** "Next" or "Done": `id` leaves, seen on every device of the account. */
  close: (id: PreviewId) => void;
  /**
   * "Try it": its screen opens, and it is seen; `onGo` just before, in the same update (the card
   * leaves as the next comes forward). The account closed, its passkey first unless its screen
   * opens in till mode too (registry.ts, `tillMode`): refused, nothing.
   */
  act: (id: PreviewId, onGo?: () => void) => void;
};

/** The platform the app runs on, among those previews target. */
function platformOf(): PreviewPlatform {
  return Platform.OS === "ios" || Platform.OS === "android" ? Platform.OS : "web";
}

/**
 * The feature previews of the profile shown (due.ts), for `audience`: `allowed` (an owner's
 * account, open or not; a card holder's, open), and `calm` (nothing over the navigation, no
 * invoice) for their arrival. `unlock`: the account's passkey, while it is closed ("Try it" asks it
 * first, but for a screen of till mode). What the profile saw is read at once, again whenever the account opens or closes and
 * whenever the app comes back to the foreground (sync.ts).
 */
export function usePreviews({
  audience,
  allowed,
  calm,
  unlock
}: {
  audience: Audience;
  allowed: boolean;
  calm: boolean;
  unlock: (() => Promise<boolean>) | null;
}): Previews {
  const desktop = useIsDesktop();
  const known = useKnownPreviews();
  const info = useMemo(() => getAppInfo(), []);

  useEffect(() => {
    void syncFeaturePreviews();
    const unfollow = onReturnToFront(() => void syncFeaturePreviews());
    const accounts = subscribeAccount(() => void syncFeaturePreviews());
    return () => {
      unfollow();
      accounts();
    };
  }, []);

  const left =
    allowed && known
      ? duePreviews({
          info,
          audience,
          layout: desktop ? "desktop" : "mobile",
          platform: platformOf(),
          state: known
        })
      : [];
  const due = left.slice(0, MAX_PREVIEWS);
  const [passed, setPassed] = useState<readonly PreviewId[]>([]);
  if (due.length === 0 && passed.length > 0) setPassed([]);
  const see = (id: PreviewId) => {
    setPassed((ids) => (ids.includes(id) ? ids : [...ids, id]));
    void markPreviewSeen(id);
  };

  const waiting = due.length > 0 && calm;
  const [arrived, setArrived] = useState(false);
  // Out at once when it is no longer calm (adjusted while rendering); in after the delay.
  if (arrived && !waiting) setArrived(false);
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => setArrived(true), ARRIVAL_DELAY_MS);
    return () => clearTimeout(timer);
  }, [waiting]);

  const go = (id: PreviewId, onGo?: () => void) => {
    onGo?.();
    const action = previewOf(id).action;
    if (action !== undefined) router.push(action);
    see(id);
  };
  // "Try it" with the account closed: its screen opens once the shell shows the account open (the
  // screens it guards included), not as the passkey's prompt resolves.
  const tried = useRef<{ id: PreviewId; onGo?: () => void } | null>(null);
  const locked = unlock !== null;
  useEffect(() => {
    const waiting = tried.current;
    if (locked || waiting === null) return;
    tried.current = null;
    go(waiting.id, waiting.onGo);
  });

  return {
    due,
    passed: passed.length,
    total: passed.length + left.length,
    arrived: arrived && waiting,
    close: see,
    act: (id, onGo) => {
      if (unlock === null || previewOf(id).tillMode) {
        go(id, onGo);
        return;
      }
      tried.current = { id, onGo };
      void unlock().then((opened) => {
        if (!opened && tried.current?.id === id) tried.current = null;
      });
    }
  };
}
