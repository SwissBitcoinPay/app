/*
 * A receipt's image in ESC/POS, the language of the receipt printers (Bluetooth, network). One
 * black and white image, drawn by the native module (ReceiptBitmap.kt): every letter prints,
 * whatever character sets the printer has.
 */

const ESC = 0x1b;
const GS = 0x1d;

/**
 * The rows of one image command: a small printer's memory holds them (many have a few kilobytes),
 * and the bands follow each other without a gap.
 */
const BAND_ROWS = 128;

/** Blank paper after the receipt, in dots: past the cutter, or the edge it is torn at. */
const FEED_DOTS = 96;

/**
 * The bytes that print `bits`, an image `width` dots wide (a multiple of 8), 1 bit per dot, rows
 * from the top, the leftmost dot in the highest bit, 1 for black: the printer reset (ESC @), the
 * image in bands (GS v 0), the paper fed (ESC J) and cut, all but a point (GS V 1; a printer
 * without a cutter ignores it).
 */
export function escposImage(bits: Uint8Array, width: number): Uint8Array {
  const rowBytes = width / 8;
  if (!Number.isInteger(rowBytes) || rowBytes < 1 || bits.length % rowBytes !== 0) {
    throw new Error(`Not an image ${width} dots wide: ${bits.length} bytes`);
  }
  const rows = bits.length / rowBytes;
  const bytes: number[] = [ESC, 0x40];
  for (let top = 0; top < rows; top += BAND_ROWS) {
    const height = Math.min(BAND_ROWS, rows - top);
    bytes.push(GS, 0x76, 0x30, 0, rowBytes & 0xff, rowBytes >> 8, height & 0xff, height >> 8);
    for (const byte of bits.subarray(top * rowBytes, (top + height) * rowBytes)) bytes.push(byte);
  }
  bytes.push(ESC, 0x4a, FEED_DOTS, GS, 0x56, 1);
  return Uint8Array.from(bytes);
}
