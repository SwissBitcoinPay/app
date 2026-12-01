import { useEffect, useRef, useState } from "react";
import { useCameraPermission, type PermissionStatus } from "react-native-vision-camera";

import { logFailure } from "@/lib/log/log";
import { withSystemUi } from "@/lib/system-ui";

/**
 * The camera's permission, null until known. Same API on the web (camera-permission.web.ts); here
 * it is VisionCamera's, the camera of the apps' scanners (CodeCamera.tsx).
 */
export type CameraPermission = { granted: boolean; canAskAgain: boolean } | null;

/**
 * VisionCamera's status as the scanners read it. `not-determined` is a permission the system can
 * still ask for: never asked on iOS; on Android, also one refused once without "Don't ask again"
 * (the system does not tell the two apart before it is asked). `denied` and `restricted` can only be
 * allowed in the system settings.
 */
function permissionOf(status: PermissionStatus): CameraPermission {
  switch (status) {
    case "authorized":
      return { granted: true, canAskAgain: false };
    case "not-determined":
      return { granted: false, canAskAgain: true };
    case "denied":
    case "restricted":
      return { granted: false, canAskAgain: false };
  }
}

/**
 * The prompt through withSystemUi: it puts the app in the background on Android, which the app's
 * lock must not take for its holder leaving it (src/lib/system-ui.ts). `pending` from `ask` until
 * the prompt is answered (or failed); `pendingFirst`: already as it mounts, for a prompt asked as it
 * shows.
 */
function useAsk(requestPermission: () => Promise<boolean>, pendingFirst = false) {
  const [pending, setPending] = useState(pendingFirst);
  const ask = () => {
    setPending(true);
    withSystemUi(requestPermission)
      .catch((error: unknown) => logFailure("Asking for the camera failed", error))
      .finally(() => setPending(false));
  };
  return { pending, ask };
}

/**
 * The camera's permission for a scanner: asked as it shows, then by its button (`ask`). Unknown
 * (null) while a prompt is asked: the scanner then waits, rather than tell a camera "not allowed"
 * before its holder answered. Otherwise the status as it is, whenever it changes: a permission that
 * becomes askable again shows the button, never a wait for a prompt nobody asks.
 */
export function useCameraAsked(): [CameraPermission, () => void] {
  const { status, requestPermission } = useCameraPermission();
  const { pending, ask } = useAsk(requestPermission, status === "not-determined");
  // Once as the scanner shows, only when the system can still ask.
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    if (status === "not-determined") ask();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, as the scanner shows
  }, []);
  return [pending ? null : permissionOf(status), ask];
}

/**
 * The camera's permission, read but not asked: its button asks (`ask`), or says where to allow it
 * once the prompt can no longer show.
 */
export function useCameraStatus(): [CameraPermission, () => void] {
  const { status, requestPermission } = useCameraPermission();
  const { ask } = useAsk(requestPermission);
  return [permissionOf(status), ask];
}
