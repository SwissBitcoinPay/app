import { File } from "expo-file-system";

import { withSystemUi } from "@/lib/system-ui";

import {
  LOGO_MIME_TYPES,
  MAX_LOGO_FILE_BYTES,
  pickedLogoOf,
  type LogoSource,
  type PickedLogo
} from "./logo-image";
import { pickImage, PickImageError } from "./pick-image";

/*
 * Where the apps take a logo from (logo-picker.ts): the photo library (expo-image-picker, as an
 * avatar's, without the system's editor: a logo is never cropped), or a file, from the system's
 * document picker (expo-file-system's `File.pickFileAsync`: the Files app on iOS, the documents of
 * Android's storage access framework), which offers PNG, JPEG and SVG files. A file's bytes tell
 * what it is (pickedLogoOf), whatever type the picker announced.
 */

export const LOGO_SOURCES: readonly LogoSource[] = ["library", "files"];

/**
 * The logo picked from `source`; null when its picker was closed without one. Rejects with a
 * PickImageError: the photo library refused ("denied"), a file that is no logo or cannot be read
 * ("unreadable").
 */
export async function pickLogoFile(source: LogoSource): Promise<PickedLogo | null> {
  if (source === "library") {
    const asset = await pickImage("library", false);
    return asset ? { kind: "raster", uri: asset.uri } : null;
  }
  // The picker resolves as closed whatever failed in it (expo-file-system 58.0.16).
  const picked = await withSystemUi(() => File.pickFileAsync({ mimeTypes: LOGO_MIME_TYPES }));
  if (picked.canceled) return null;
  const file = picked.result;
  // Its size first: a file too large is never read (0 when the system does not tell).
  if (file.size > MAX_LOGO_FILE_BYTES) {
    throw new PickImageError("unreadable", "The file is too large");
  }
  let bytes: Uint8Array;
  try {
    bytes = await file.bytes();
  } catch (error) {
    throw new PickImageError("unreadable", error instanceof Error ? error.message : String(error));
  }
  return pickedLogoOf(bytes);
}
