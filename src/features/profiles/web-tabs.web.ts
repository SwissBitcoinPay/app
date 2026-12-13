import { DEVICE_PROFILES_KEY } from "@/lib/profiles/registry-format";
import { deviceProfiles, refreshDeviceProfiles } from "@/lib/profiles/registry";
import type { DeviceProfiles } from "@/lib/profiles/registry-format";
import { activeSlot } from "@/lib/profiles/slots";

import { reloadApp } from "./reload";

let following = false;

/**
 * The browser's other tabs of the app share its `localStorage`: a profile changed in one
 * (src/lib/profiles/registry.ts) is read again in the others. Each keeps the profile it shows
 * until it reloads, but one whose profile slot another tab removed ("Leave the business", or the
 * whole device logged out) reloads at once: it would show what the storage no longer holds.
 */
export function followProfilesOfOtherTabs(): void {
  if (following || typeof window === "undefined") return;
  following = true;
  window.addEventListener("storage", (event) => {
    // `key` null: the whole storage was cleared ("Log out" in another tab).
    if (event.key !== null && event.key !== DEVICE_PROFILES_KEY) return;
    const slot = activeSlot();
    const holds = (profiles: DeviceProfiles | null) =>
      !!profiles?.slots.some((entry) => entry.slot === slot && entry.state === "ready");
    const held = holds(deviceProfiles());
    void refreshDeviceProfiles().then((profiles) => {
      if (event.key === null || event.newValue === null || (held && !holds(profiles))) {
        void reloadApp("profile removed in another tab");
      }
    });
  });
}
