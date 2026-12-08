import { useCallback, type ReactNode } from "react";

import { logoPng, type LogoSource } from "./logo-image";
import { LOGO_SOURCES, pickLogoFile } from "./logo-source";
import { useSvgRaster } from "./svg-logo";

export type { LogoSource } from "./logo-image";

/*
 * Picking the business's full logo ("Settings › Identity"): a PNG, a JPEG or an SVG, of any shape,
 * made the PNG the customers see (logo-image.ts): never cropped nor enlarged, its transparency
 * kept, of one record on the relays. The apps offer the photo library and the files
 * (logo-source.ts), the web the browser's file picker (logo-source.web.ts). An SVG is drawn by a
 * browser engine (svg-raster.ts): in the page on the web, in a hidden WebView in the apps, which
 * `host` holds.
 */

export function useLogoPicker(): {
  /** Sources offered: web ["files"] (the browser's file picker opens directly); apps ["library", "files"]. */
  sources: readonly LogoSource[];
  /**
   * Picks then converts: PNG bytes ≤ MAX_IMAGE_BYTES; null when the picker was closed without a
   * file. Rejects with PickImageError (src/features/media/pick-image.ts).
   */
  pick: (source: LogoSource) => Promise<Uint8Array | null>;
  /** To render in the screen using the picker (hidden WebView host for SVG on apps; null on web). */
  host: ReactNode;
} {
  const { rasterize, host } = useSvgRaster();
  const pick = useCallback(
    async (source: LogoSource) => {
      const picked = await pickLogoFile(source);
      if (!picked) return null;
      return picked.kind === "svg" ? rasterize(picked.text) : logoPng(picked.uri);
    },
    [rasterize]
  );
  return { sources: LOGO_SOURCES, pick, host };
}
