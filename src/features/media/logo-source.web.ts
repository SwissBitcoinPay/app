import * as ImagePicker from "expo-image-picker";

import { base64ToBytes } from "@/lib/base64";
import { withSystemUi } from "@/lib/system-ui";

import { pickedLogoOf, type LogoSource, type PickedLogo } from "./logo-image";
import { PickImageError } from "./pick-image";

/*
 * Where the web takes a logo from (logo-picker.ts): the browser's file picker, opened at once
 * (expo-image-picker's, of images: PNG, JPEG and SVG among them), read whole. A file's bytes tell
 * what it is (pickedLogoOf), whatever type the browser announced.
 */

export const LOGO_SOURCES: readonly LogoSource[] = ["files"];

/**
 * As the apps' (logo-source.ts): the logo picked, null when the picker was closed without one.
 * Rejects with a PickImageError ("unreadable").
 */
export async function pickLogoFile(_source: LogoSource): Promise<PickedLogo | null> {
  let result: ImagePicker.ImagePickerResult;
  try {
    result = await withSystemUi(() =>
      ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], base64: true, quality: 1 })
    );
  } catch (error) {
    throw new PickImageError("unreadable", error instanceof Error ? error.message : String(error));
  }
  const asset = result.canceled ? undefined : result.assets[0];
  if (!asset) return null;
  const bytes = asset.base64 ? base64ToBytes(asset.base64.replace(/\s+/g, "")) : null;
  if (!bytes) throw new PickImageError("unreadable", "The file could not be read");
  return pickedLogoOf(bytes);
}
