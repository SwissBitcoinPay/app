import { reloadAppAsync } from "expo";

/**
 * Reloads the app's JavaScript (Expo's `reloadAppAsync`: release and debug builds, Android and
 * iOS), to start again in the profile slot just chosen (src/lib/profiles/slots.ts). The router
 * starts again from the link the process was opened with: src/app/+native-intent.ts leads it to
 * the start after such a reload (relaunch.ts). Same API on the web: reload.web.ts.
 */
export function reloadApp(reason: string): Promise<void> {
  return reloadAppAsync(reason);
}
