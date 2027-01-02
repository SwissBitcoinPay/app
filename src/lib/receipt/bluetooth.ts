import { PermissionsAndroid, Platform } from "react-native";

import { accessTo, askAccess, openAndroidSettings, type Access } from "@/lib/android-access";

/** From Android 12 (API 31), the user allows the devices around; before, installing the app does. */
const ASKED_FROM = 31;

/** Whether the app may reach the paired devices; with `ask`, asks for them when it may not yet. */
export async function bluetoothAccess(ask: boolean): Promise<Access> {
  if (Number(Platform.Version) < ASKED_FROM) return "granted";
  const permission = PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT;
  return ask ? askAccess(permission) : accessTo(permission);
}

/** Android's Bluetooth settings (`Settings.ACTION_BLUETOOTH_SETTINGS`): where a printer is paired. */
export function openBluetoothSettings(): Promise<void> {
  return openAndroidSettings("android.settings.BLUETOOTH_SETTINGS");
}
