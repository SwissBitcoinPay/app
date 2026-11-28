/**
 * Fake of react-native-nitro-zxing for Jest (a native module): reads the codes of a frame of the
 * VisionCamera fake (jest/vision-camera.tsx) as zxing-cpp would, each as its raw value.
 */
import type { Frame } from "./vision-camera";

/** A code read, as zxing-cpp gives it: its text, none when it is not text. */
export type Barcode = { rawValue: string | undefined };

export function useBarcodeScanner(_options: { barcodeFormats: string[] }): {
  scanCodes: (frame: Frame) => Barcode[];
} {
  return {
    scanCodes: (frame) => frame.codes.map((rawValue) => ({ rawValue }))
  };
}
