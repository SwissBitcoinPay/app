import { DEVICE_PROFILES_KEY, parseDeviceProfiles, type DeviceProfiles } from "./registry-format";

/**
 * Same API as registry-store.ts, in the browser's `localStorage`, like the point of sale's
 * profile. Every tab of the app reads the same record (src/features/profiles/web-tabs.ts).
 */

export async function loadStoredProfiles(): Promise<
  DeviceProfiles | "newer" | "unreadable" | null
> {
  const stored = localStorage.getItem(DEVICE_PROFILES_KEY);
  if (stored === null) return null;
  try {
    return parseDeviceProfiles(JSON.parse(stored)) ?? "unreadable";
  } catch {
    return "unreadable";
  }
}

export async function saveStoredProfiles(profiles: DeviceProfiles): Promise<void> {
  localStorage.setItem(DEVICE_PROFILES_KEY, JSON.stringify(profiles));
}

export async function clearStoredProfiles(): Promise<void> {
  localStorage.removeItem(DEVICE_PROFILES_KEY);
}
